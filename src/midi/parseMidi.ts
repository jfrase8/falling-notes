import { Midi } from '@tonejs/midi'
import type { NoteEvent, ParsedMidi, TrackInfo } from '../types'

const MIDDLE_C = 60
/** Rolled chords with at least this many notes are treated as two-hand arpeggios. */
const ARPEGGIO_MIN_NOTES = 4
/** Longest gap between consecutive note starts within a rolled chord, in seconds. */
const ROLL_MAX_GAP = 0.2
/** Widest span, in semitones, a hand covers when it takes arpeggio notes on top of its own notes. */
const HAND_REACH = 12
/** Timing slack in seconds (MuseScore ends notes a tick early). */
const EPS = 0.005

/**
 * Multi-track files: tracks whose average pitch sits in the lower half are the left hand.
 * Single-track files (or tracks with the same range): split at middle C.
 */
function assignHands(notes: NoteEvent[], trackCount: number) {
  const sum = new Array<number>(trackCount).fill(0)
  const count = new Array<number>(trackCount).fill(0)
  for (const n of notes) {
    sum[n.track] += n.midi
    count[n.track]++
  }
  const means = sum.map((s, i) => s / count[i])
  const lowest = Math.min(...means)
  const highest = Math.max(...means)

  if (trackCount < 2 || highest - lowest < 3) {
    for (const n of notes) n.trackHand = n.midi < MIDDLE_C ? 0 : 1
    return
  }
  const threshold = (lowest + highest) / 2
  for (const n of notes) n.trackHand = means[n.track] < threshold ? 0 : 1
}

/**
 * Rolled chords (arpeggios): within one track, a run of staggered note starts moving in one pitch
 * direction, with every note still held when the next one starts. Written-out broken chords don't
 * qualify because each note is released before the next one sounds. `notes` must be sorted by time.
 */
function findRolledChords(notes: NoteEvent[], trackCount: number): NoteEvent[][] {
  const chords: NoteEvent[][] = []
  for (let track = 0; track < trackCount; track++) {
    const trackNotes = notes.filter((n) => n.track === track)
    let start = 0
    while (start < trackNotes.length) {
      let end = start + 1
      let direction = 0
      let heldUntil = trackNotes[start].time + trackNotes[start].duration
      for (; end < trackNotes.length; end++) {
        const prev = trackNotes[end - 1]
        const next = trackNotes[end]
        const gap = next.time - prev.time
        const step = Math.sign(next.midi - prev.midi)
        if (gap < EPS || gap > ROLL_MAX_GAP || step === 0 || step === -direction || heldUntil <= next.time + EPS) break
        direction = step
        heldUntil = Math.min(heldUntil, next.time + next.duration)
      }
      if (end - start >= ARPEGGIO_MIN_NOTES) chords.push(trackNotes.slice(start, end))
      start = end
    }
  }
  return chords
}

/**
 * Sets `arpeggioHand`: the lower half of each rolled chord goes to the left hand, the upper half to
 * the right (an odd middle note joins its nearer neighbor). A chord keeps its track hands when a hand
 * that would take notes is playing its own notes out of reach of them, e.g. a melody over a one-hand roll.
 */
function splitArpeggios(notes: NoteEvent[], trackCount: number) {
  for (const n of notes) n.arpeggioHand = n.trackHand

  for (const chord of findRolledChords(notes, trackCount)) {
    const byPitch = [...chord].sort((a, b) => a.midi - b.midi)
    let leftCount = byPitch.length >> 1
    if (byPitch.length % 2) {
      const mid = byPitch[leftCount].midi
      if (mid - byPitch[leftCount - 1].midi <= byPitch[leftCount + 1].midi - mid) leftCount++
    }
    const handOf = (i: number): 0 | 1 => (i < leftCount ? 0 : 1)

    const first = chord[0].time
    const last = chord[chord.length - 1].time
    const playable = ([0, 1] as const).every((hand) => {
      const taken = byPitch.filter((_, i) => handOf(i) === hand)
      if (taken.every((n) => n.trackHand === hand)) return true
      const own = notes.filter(
        (n) => n.trackHand === hand && !chord.includes(n) && n.time < last + ROLL_MAX_GAP && n.time + n.duration > first + EPS,
      )
      const pitches = [...taken, ...own].map((n) => n.midi)
      return own.length === 0 || Math.max(...pitches) - Math.min(...pitches) <= HAND_REACH
    })
    if (playable) byPitch.forEach((n, i) => (n.arpeggioHand = handOf(i)))
  }
}

export async function parseMidiFile(file: File): Promise<ParsedMidi> {
  const midi = new Midi(await file.arrayBuffer())
  const tracks: TrackInfo[] = []
  const notes: NoteEvent[] = []

  for (const track of midi.tracks) {
    if (track.notes.length === 0 || track.instrument.percussion) continue
    const index = tracks.length
    tracks.push({
      index,
      name: track.name || `Track ${index + 1}`,
      instrument: track.instrument.name,
      noteCount: track.notes.length,
    })
    for (const n of track.notes) {
      notes.push({
        midi: n.midi,
        time: n.time,
        duration: Math.max(n.duration, 0.03),
        velocity: n.velocity,
        track: index,
        hand: 1,
        trackHand: 1,
        arpeggioHand: 1,
      })
    }
  }

  notes.sort((a, b) => a.time - b.time || a.midi - b.midi)

  assignHands(notes, tracks.length)
  splitArpeggios(notes, tracks.length)
  // The store re-picks `hand` from the split-arpeggios setting when the file is loaded.
  for (const n of notes) n.hand = n.trackHand

  const lastNoteEnd = notes.reduce((m, n) => Math.max(m, n.time + n.duration), 0)

  return {
    name: midi.name || file.name,
    duration: Math.max(midi.duration, lastNoteEnd),
    bpm: midi.header.tempos[0]?.bpm ?? 120,
    tracks,
    notes,
  }
}
