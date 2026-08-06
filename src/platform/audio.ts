// Tiny synthesized SFX, no assets — verbatim port of vortex.html:344-366.
// Triggered by draining World's per-tick event queue once per real frame
// (GameCanvas.tsx), mirroring the old TS engine's `events` array design.
import type { ImpactStyle, PlatformHaptics } from './haptics';

const EVENT_NAMES = ['fire', 'hit', 'spawn', 'death', 'zap', 'level'] as const;
type EventName = (typeof EVENT_NAMES)[number];

let actx: AudioContext | null = null;

// Must be called from a user-gesture handler (browsers block AudioContext
// creation otherwise) — matches the original's ensureAudio() calls sprinkled
// across keydown/touchstart/mousedown/click (vortex.html:345, 536, 555, 591, 626).
export function ensureAudio(): void {
  if (actx) return;
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctor) actx = new Ctor();
  } catch {
    // matches the original's silent try/catch (vortex.html:345)
  }
}

function beep(freq: number, dur: number, type: OscillatorType, gain: number, sweep?: number): void {
  if (!actx) return;
  const t0 = actx.currentTime;
  const osc = actx.createOscillator();
  const g = actx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (sweep) osc.frequency.exponentialRampToValueAtTime(Math.max(20, sweep), t0 + dur);
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  osc.connect(g).connect(actx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

const sfx: Record<EventName, () => void> = {
  fire: () => beep(760, 0.08, 'square', 0.09, 300),
  hit: () => beep(180, 0.16, 'sawtooth', 0.15, 60),
  spawn: () => beep(90, 0.12, 'sine', 0.06, 140),
  death: () => beep(220, 0.5, 'sawtooth', 0.18, 40),
  zap: () => beep(1200, 0.35, 'sawtooth', 0.2, 80),
  level: () => beep(500, 0.6, 'triangle', 0.15, 900),
};

// Haptics is new (not in the original), but reuses this same event drain —
// only the events with real tactile weight get an impact.
const HAPTICS_FOR_EVENT: Partial<Record<EventName, ImpactStyle>> = {
  hit: 'light',
  death: 'heavy',
  zap: 'medium',
};

// `codes` matches engine/src/entities.rs's EngineEvent discriminant order
// exactly — World::take_events() encodes each queued event as that enum
// cast to u8.
export function drainEvents(codes: Uint8Array, haptics: PlatformHaptics): void {
  for (const code of codes) {
    const name = EVENT_NAMES[code];
    if (!name) continue;
    sfx[name]();
    const style = HAPTICS_FOR_EVENT[name];
    if (style) haptics.impact(style);
  }
}
