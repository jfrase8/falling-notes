import { ArrayBufferTarget, FileSystemWritableFileStreamTarget, Muxer } from 'mp4-muxer'
import { Scheduler, SplendidGrandPiano } from 'smplr'
import type { RootState } from '@react-three/fiber'
import { LEAD_IN, playbackEngine } from '../audio/playbackEngine'
import { usePlayerStore } from '../store/usePlayerStore'
import { createFileInFolder, getExportFolder } from './exportFolder'

const WIDTH = 1920
const HEIGHT = 1080
const FPS = 60
const VIDEO_BITRATE = 24_000_000
const AUDIO_BITRATE = 256_000
const SAMPLE_RATE = 48_000
/** Seconds after the last note so release tails and particles play out. */
const TAIL = 3
/** Frames rendered (not encoded) before the export so leftover particles and pulses fade out. */
const WARMUP_FRAMES = FPS * 3

/** While active, the scene reads song time from here instead of the live playback clock. */
export const exportClock = { active: false, time: 0 }

let getRoot: (() => RootState) | null = null
export function registerExportRoot(get: () => RootState) {
  getRoot = get
}

export type ExportPhase = 'audio' | 'video' | 'saving'
export interface ExportProgress {
  phase: ExportPhase
  /** 0..1 within the phase. */
  progress: number
}

type SavePicker = (options: {
  startIn?: 'videos'
  suggestedName: string
  types: { description: string; accept: Record<string, string[]> }[]
}) => Promise<FileSystemFileHandle>

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function abortError() {
  return new DOMException('Export cancelled', 'AbortError')
}

/** Renders the song's audio offline (faster than real time, sample-exact). */
async function renderAudio(totalSeconds: number): Promise<AudioBuffer> {
  const { audioMode, parsedNotes, playbackRate: rate, volume, audioFile, audioOffset } = usePlayerStore.getState()
  const ctx = new OfflineAudioContext(2, Math.ceil(totalSeconds * SAMPLE_RATE), SAMPLE_RATE)

  if (audioMode === 'soundfont') {
    const piano = SplendidGrandPiano(ctx, {
      volume: volume * 127,
      // Offline rendering has no running clock: hand every note to the audio graph immediately.
      scheduler: Scheduler(ctx, { lookaheadMs: Number.POSITIVE_INFINITY }),
    })
    await piano.ready
    for (const n of parsedNotes) {
      piano.start({
        note: n.midi,
        velocity: Math.round(n.velocity * 127),
        time: (n.time + LEAD_IN) / rate,
        duration: n.duration / rate,
      })
    }
  } else if (audioFile) {
    const buffer = await ctx.decodeAudioData(await audioFile.arrayBuffer())
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = rate
    const gain = ctx.createGain()
    gain.gain.value = volume
    source.connect(gain).connect(ctx.destination)
    // Song time s plays media time s + offset; the video starts at song time -LEAD_IN.
    source.start(Math.max(0, (LEAD_IN - audioOffset) / rate), Math.max(0, audioOffset - LEAD_IN))
  }

  return ctx.startRendering()
}

async function pickAudioCodec(): Promise<{ muxer: 'aac' | 'opus'; config: AudioEncoderConfig }> {
  const base = { sampleRate: SAMPLE_RATE, numberOfChannels: 2, bitrate: AUDIO_BITRATE }
  const aac = { ...base, codec: 'mp4a.40.2' }
  if ((await AudioEncoder.isConfigSupported(aac)).supported) return { muxer: 'aac', config: aac }
  return { muxer: 'opus', config: { ...base, codec: 'opus' } }
}

async function pickVideoConfig(): Promise<VideoEncoderConfig> {
  for (const codec of ['avc1.64002A', 'avc1.4D402A', 'avc1.42002A']) {
    const config: VideoEncoderConfig = {
      codec,
      width: WIDTH,
      height: HEIGHT,
      framerate: FPS,
      bitrate: VIDEO_BITRATE,
      latencyMode: 'quality',
      avc: { format: 'avc' },
    }
    if ((await VideoEncoder.isConfigSupported(config)).supported) return config
  }
  throw new Error('This browser cannot encode H.264 video.')
}

/**
 * Renders the whole song (with lead-in) to a 1080p60 MP4, one exact frame at a time, independent of
 * how fast the machine draws. Must be called from a click handler (it opens a save dialog first).
 */
export async function exportVideo(onProgress: (p: ExportProgress) => void, signal: AbortSignal): Promise<void> {
  const state = usePlayerStore.getState()
  const baseName =
    (state.midiName || state.midiFile?.name.replace(/\.midi?$/i, '') || 'falling-notes')
      .replace(/[\\/:*?"<>|]/g, '_')
      .trim() || 'falling-notes'

  // Start the save dialog / folder permission prompt before any other await so it keeps the
  // click's user activation. Without a chosen folder, ask where to save each time.
  const folder = getExportFolder()
  const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker
  const handlePromise = folder
    ? createFileInFolder(folder, baseName, '.mp4')
    : picker?.({
        startIn: 'videos',
        suggestedName: `${baseName}.mp4`,
        types: [{ description: 'MP4 video', accept: { 'video/mp4': ['.mp4'] } }],
      })

  const root = getRoot?.()
  if (!root) throw new Error('The visualizer is not ready yet.')

  const handle = handlePromise ? await handlePromise : null
  const fileStream = handle ? await handle.createWritable() : null

  playbackEngine.pause()
  const { duration, playbackRate: rate } = usePlayerStore.getState()
  const totalSeconds = (LEAD_IN + duration) / rate + TAIL
  const totalFrames = Math.ceil(totalSeconds * FPS)

  const prevSize = { ...root.size }
  let videoEncoder: VideoEncoder | null = null
  let audioEncoder: AudioEncoder | null = null
  let failure: unknown = null
  const fail = (e: unknown) => {
    failure ??= e
  }

  try {
    // ---------------------------------------------------------------- audio
    onProgress({ phase: 'audio', progress: 0 })
    const audio = await renderAudio(totalSeconds)
    if (signal.aborted) throw abortError()

    const audioCodec = await pickAudioCodec()
    const videoConfig = await pickVideoConfig()

    const target = fileStream ? new FileSystemWritableFileStreamTarget(fileStream) : new ArrayBufferTarget()
    const muxer = new Muxer({
      target,
      video: { codec: 'avc', width: WIDTH, height: HEIGHT, frameRate: FPS },
      audio: { codec: audioCodec.muxer, numberOfChannels: 2, sampleRate: SAMPLE_RATE },
      fastStart: fileStream ? false : 'in-memory',
      firstTimestampBehavior: 'offset',
    })

    // Encode all audio up front, then interleave it with the video chunks by timestamp.
    const audioChunks: { chunk: EncodedAudioChunk; meta?: EncodedAudioChunkMetadata }[] = []
    audioEncoder = new AudioEncoder({ output: (chunk, meta) => audioChunks.push({ chunk, meta }), error: fail })
    audioEncoder.configure(audioCodec.config)
    const BLOCK = 4096
    const channels = [audio.getChannelData(0), audio.getChannelData(1)]
    for (let offset = 0; offset < audio.length; offset += BLOCK) {
      const frames = Math.min(BLOCK, audio.length - offset)
      const data = new Float32Array(frames * 2)
      data.set(channels[0].subarray(offset, offset + frames), 0)
      data.set(channels[1].subarray(offset, offset + frames), frames)
      const audioData = new AudioData({
        format: 'f32-planar',
        sampleRate: SAMPLE_RATE,
        numberOfFrames: frames,
        numberOfChannels: 2,
        timestamp: Math.round((offset * 1e6) / SAMPLE_RATE),
        data,
      })
      audioEncoder.encode(audioData)
      audioData.close()
    }
    await audioEncoder.flush()
    audioEncoder.close()
    audioEncoder = null
    if (failure) throw failure

    let nextAudio = 0
    const addAudioUpTo = (timestampUs: number) => {
      while (nextAudio < audioChunks.length && audioChunks[nextAudio].chunk.timestamp <= timestampUs) {
        const { chunk, meta } = audioChunks[nextAudio++]
        muxer.addAudioChunk(chunk, meta)
      }
    }

    // ---------------------------------------------------------------- video
    videoEncoder = new VideoEncoder({
      output: (chunk, meta) => {
        addAudioUpTo(chunk.timestamp)
        muxer.addVideoChunk(chunk, meta)
      },
      error: fail,
    })
    videoEncoder.configure(videoConfig)

    // Take over the render loop at a fixed 1920x1080, then let React apply the new size.
    exportClock.active = true
    exportClock.time = -LEAD_IN
    root.setFrameloop('never')
    root.setDpr(1)
    root.setSize(WIDTH, HEIGHT)
    await sleep(150)

    const canvas = root.gl.domElement
    const step = 1 / FPS
    let clock = 0
    for (let i = 0; i < WARMUP_FRAMES; i++) root.advance((clock += step))

    onProgress({ phase: 'video', progress: 0 })
    const frameUs = 1e6 / FPS
    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) throw abortError()
      if (failure) throw failure

      exportClock.time = -LEAD_IN + i * step * rate
      root.advance((clock += step))

      const frame = new VideoFrame(canvas, { timestamp: Math.round(i * frameUs), duration: Math.round(frameUs) })
      videoEncoder.encode(frame, { keyFrame: i % (FPS * 2) === 0 })
      frame.close()

      while (videoEncoder.encodeQueueSize > 6) {
        await new Promise((r) => videoEncoder!.addEventListener('dequeue', r, { once: true }))
      }
      if (i % 15 === 0) {
        onProgress({ phase: 'video', progress: i / totalFrames })
        await sleep(0)
      }
    }

    onProgress({ phase: 'saving', progress: 1 })
    await videoEncoder.flush()
    videoEncoder.close()
    videoEncoder = null
    if (failure) throw failure
    addAudioUpTo(Number.POSITIVE_INFINITY)
    muxer.finalize()

    if (fileStream) {
      await fileStream.close()
    } else {
      const url = URL.createObjectURL(new Blob([(target as ArrayBufferTarget).buffer], { type: 'video/mp4' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `${baseName}.mp4`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    }
  } catch (e) {
    if (videoEncoder && videoEncoder.state !== 'closed') videoEncoder.close()
    if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close()
    await fileStream?.abort().catch(() => {})
    // createFileInFolder made an empty file up front; don't leave it behind.
    if (folder && handle) await folder.removeEntry(handle.name).catch(() => {})
    throw e
  } finally {
    exportClock.active = false
    root.setDpr([1, 2])
    root.setSize(prevSize.width, prevSize.height, prevSize.top, prevSize.left)
    root.setFrameloop('always')
  }
}
