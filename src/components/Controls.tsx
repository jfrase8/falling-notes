import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { Button, FileTrigger, Slider, SliderThumb, SliderTrack } from 'react-aria-components'
import { playback } from '../audio/usePlayback'
import { usePlayerStore } from '../store/usePlayerStore'
import { ExportSection } from './ExportButton'
import { GradientEditor, gradientCss } from './GradientEditor'
import { ColorButton, Icon, IconButton, Row, Section, Segmented, SelectField, Toggle } from './ui'
import { PULSE_STYLES, type AudioMode, type NoteColorMode, type PulseStyle } from '../types'

function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function Controls() {
  const audioMode = usePlayerStore((s) => s.audioMode)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const currentTime = usePlayerStore((s) => s.currentTime)
  const duration = usePlayerStore((s) => s.duration)
  const midiFile = usePlayerStore((s) => s.midiFile)
  const audioFile = usePlayerStore((s) => s.audioFile)
  const soundfontReady = usePlayerStore((s) => s.soundfontReady)
  const soundfontProgress = usePlayerStore((s) => s.soundfontProgress)
  const error = usePlayerStore((s) => s.error)
  const noteColors = usePlayerStore((s) => s.noteColors)
  const setNoteColors = usePlayerStore((s) => s.setNoteColors)
  const splitArpeggios = usePlayerStore((s) => s.splitArpeggios)
  const setSplitArpeggios = usePlayerStore((s) => s.setSplitArpeggios)
  const backgroundPulses = usePlayerStore((s) => s.backgroundPulses)
  const setBackgroundPulses = usePlayerStore((s) => s.setBackgroundPulses)
  const pulseStyle = usePlayerStore((s) => s.pulseStyle)
  const setPulseStyle = usePlayerStore((s) => s.setPulseStyle)

  // --- panel chrome: drag by the header, collapse to the header, or hide entirely ---
  const panelRef = useRef<HTMLDivElement>(null)
  const dragOffset = useRef<{ dx: number; dy: number } | null>(null)
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const [collapsed, setCollapsed] = useState(false)
  // 'button' (the × button) leaves a small reopen button; 'full' (the H key) leaves nothing on screen
  // but a fading hint.
  const [hidden, setHidden] = useState<false | 'button' | 'full'>(false)

  const onDragStart = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button') || !panelRef.current) return
    const rect = panelRef.current.getBoundingClientRect()
    dragOffset.current = { dx: e.clientX - rect.left, dy: e.clientY - rect.top }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onDragMove = (e: PointerEvent<HTMLDivElement>) => {
    const offset = dragOffset.current
    if (!offset || !panelRef.current) return
    const rect = panelRef.current.getBoundingClientRect()
    // Keep the header reachable: never let the panel leave the window.
    setPos({
      x: Math.min(Math.max(e.clientX - offset.dx, 0), Math.max(window.innerWidth - rect.width, 0)),
      y: Math.min(Math.max(e.clientY - offset.dy, 0), Math.max(window.innerHeight - 40, 0)),
    })
  }
  const onDragEnd = () => {
    dragOffset.current = null
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (e.code !== 'KeyH' || e.ctrlKey || e.metaKey || e.altKey) return
      if (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && (el as HTMLInputElement).type !== 'range') return
      setHidden((h) => (h ? false : 'full'))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const loadingPiano = audioMode === 'soundfont' && !!midiFile && !soundfontReady
  const canPlay = duration > 0 && !loadingPiano && (audioMode === 'soundfont' ? !!midiFile : !!audioFile)

  if (hidden === 'full') {
    // Nothing stays on screen; the hint fades out after a moment.
    return (
      <div className="hide-hint" role="status">
        Press H to show settings
      </div>
    )
  }

  if (hidden) {
    return (
      <Button className="reopen" onPress={() => setHidden(false)}>
        Show settings
      </Button>
    )
  }

  const colorDots: Record<NoteColorMode, ReactNode> = {
    solid: <span className="mode-dot" style={{ background: noteColors.solid }} />,
    hands: (
      <span className="mode-dot split" style={{ background: `linear-gradient(90deg, ${noteColors.left} 50%, ${noteColors.right} 50%)` }} />
    ),
    gradient: <span className="mode-dot" style={{ background: gradientCss(noteColors.gradientStops, 90) }} />,
  }

  return (
    <div
      ref={panelRef}
      className={collapsed ? 'controls collapsed' : 'controls'}
      style={pos ? { left: pos.x, top: pos.y } : undefined}
    >
      <div
        className="panel-header"
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
      >
        <Button className="play" isDisabled={!canPlay} onPress={playback.toggle} aria-label={isPlaying ? 'Pause' : 'Play'}>
          {isPlaying ? '❚❚' : '▶'}
        </Button>
        <span className="time">
          {formatTime(currentTime)}
          <span className="time-total"> / {formatTime(duration)}</span>
        </span>
        <span className="spacer" />
        <IconButton label={collapsed ? 'Expand settings' : 'Collapse settings'} onPress={() => setCollapsed((c) => !c)}>
          <Icon name={collapsed ? 'down' : 'up'} />
        </IconButton>
        <IconButton label="Hide settings (H)" onPress={() => setHidden('button')}>
          <Icon name="close" />
        </IconButton>
      </div>

      {!collapsed && (
        <>
          <Slider
            className="seek"
            aria-label="Seek"
            minValue={0}
            maxValue={duration || 1}
            step={0.01}
            value={Math.min(currentTime, duration || 1)}
            isDisabled={duration <= 0}
            onChange={(v) => playback.seek(v as number)}
          >
            <SliderTrack className="seek-track">
              {({ state }) => (
                <>
                  <span className="seek-fill" style={{ width: `${state.getThumbPercent(0) * 100}%` }} />
                  <SliderThumb className="seek-thumb" />
                </>
              )}
            </SliderTrack>
          </Slider>

          <Section title="Song">
            <Row label="MIDI">
              <FileTrigger acceptedFileTypes={['.mid', '.midi', 'audio/midi']} onSelect={(files) => files?.[0] && void playback.loadMidi(files[0])}>
                <Button className="file-btn">{midiFile?.name ?? 'Choose a MIDI file'}</Button>
              </FileTrigger>
            </Row>
            <Row label="Audio">
              <FileTrigger
                acceptedFileTypes={['.mp3', '.wav', 'audio/mpeg', 'audio/wav']}
                onSelect={(files) => files?.[0] && playback.loadAudio(files[0])}
              >
                <Button className={audioFile ? 'file-btn' : 'file-btn empty'}>{audioFile?.name ?? 'Optional MP3 or WAV'}</Button>
              </FileTrigger>
              {audioFile && (
                <IconButton label="Remove audio" onPress={playback.removeAudio}>
                  <Icon name="close" />
                </IconButton>
              )}
            </Row>
            <Row label="Sound">
              <Segmented<AudioMode>
                label="Sound source"
                value={audioMode}
                onChange={playback.setMode}
                options={[
                  { id: 'soundfont', label: 'Piano' },
                  { id: 'audio-track', label: 'Audio file', isDisabled: !audioFile },
                ]}
              />
            </Row>
          </Section>

          <Section title="Notes">
            <Segmented<NoteColorMode>
              label="Note color mode"
              value={noteColors.mode}
              onChange={(mode) => setNoteColors({ mode })}
              options={[
                { id: 'solid', label: <>{colorDots.solid}Solid</> },
                { id: 'hands', label: <>{colorDots.hands}Hands</> },
                { id: 'gradient', label: <>{colorDots.gradient}Gradient</> },
              ]}
            />

            {noteColors.mode === 'solid' && (
              <Row label="Color">
                <ColorButton label="Note color" value={noteColors.solid} onChange={(solid) => setNoteColors({ solid })} />
              </Row>
            )}

            {noteColors.mode === 'hands' && (
              <>
                <Row label="Colors">
                  <span className="swatch-pair">
                    <ColorButton label="Left hand color" value={noteColors.left} onChange={(left) => setNoteColors({ left })} />
                    Left
                  </span>
                  <span className="swatch-pair">
                    <ColorButton label="Right hand color" value={noteColors.right} onChange={(right) => setNoteColors({ right })} />
                    Right
                  </span>
                </Row>
                <Toggle isSelected={splitArpeggios} onChange={setSplitArpeggios}>
                  Split arpeggios between hands
                </Toggle>
              </>
            )}

            {noteColors.mode === 'gradient' && (
              <>
                <GradientEditor stops={noteColors.gradientStops} onChange={(gradientStops) => setNoteColors({ gradientStops })} />
                <Row label="Angle">
                  <Slider
                    className="mini-slider"
                    aria-label="Gradient angle"
                    minValue={0}
                    maxValue={360}
                    value={noteColors.gradientAngle}
                    onChange={(v) => setNoteColors({ gradientAngle: v as number })}
                  >
                    <SliderTrack className="seek-track">
                      {({ state }) => (
                        <>
                          <span className="seek-fill" style={{ width: `${state.getThumbPercent(0) * 100}%` }} />
                          <SliderThumb className="seek-thumb" />
                        </>
                      )}
                    </SliderTrack>
                  </Slider>
                  <span className="value">{noteColors.gradientAngle}°</span>
                </Row>
              </>
            )}

            <Row label="Pulses">
              <SelectField<PulseStyle>
                label="Background pulse style"
                value={pulseStyle}
                onChange={setPulseStyle}
                options={[...PULSE_STYLES]}
                isDisabled={!backgroundPulses}
              />
              <Toggle isSelected={backgroundPulses} onChange={setBackgroundPulses} label="Background pulses" />
            </Row>
          </Section>

          <ExportSection disabled={!canPlay} />
        </>
      )}

      {(error || loadingPiano) && (
        <div className={error ? 'status error' : 'status'} role="status">
          {error ?? `Loading piano samples… ${Math.round(soundfontProgress * 100)}%`}
        </div>
      )}
    </div>
  )
}
