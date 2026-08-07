// Synthesized SFX (verbatim port of vortex.html:344-366) plus a looping
// background music track (new, not in the original — user-requested).
// SFX are triggered by draining World's per-tick event queue once per real
// frame (GameCanvas.tsx), mirroring the old TS engine's `events` array
// design.
import type { ImpactStyle, PlatformHaptics } from './haptics';

// 'shieldsave' appended last, matching engine/src/entities.rs's EngineEvent
// enum (ShieldSave is appended after PowerUp there too) — this array is
// order-coupled to that enum's discriminants via drainEvents below.
const EVENT_NAMES = ['fire', 'hit', 'spawn', 'death', 'zap', 'level', 'powerup', 'shieldsave'] as const;
type EventName = (typeof EVENT_NAMES)[number];

// import.meta.env.BASE_URL (not a hardcoded leading slash) so this resolves
// correctly under GitHub Pages' /arctron/ subpath build, not just root-served
// builds (Tauri/local dev) — Vite only base-rewrites asset references it
// processes at build time (imports, HTML), not a runtime fetch() URL string.
const MUSIC_SRC = `${import.meta.env.BASE_URL}sounds/music/background-music.mp3`;
const MUSIC_VOLUME = 0.35;

let actx: AudioContext | null = null;
let muted = false;

// Music plays through the same AudioContext as the SFX (an
// AudioBufferSourceNode + GainNode), fetched and decoded once, rather than
// through an <audio> element — the Tauri desktop build's webview
// (WebKitGTK on Linux) failed to play an <audio src="..."> pointed at a
// bundled asset (silently: the underlying tauri://-protocol asset serving
// doesn't handle the range/streaming requests a media element issues the
// same way a plain fetch() does), while `fetch()`-based loading of every
// other bundled asset — including this same file, decoded below — works
// identically across web/Android/Linux. Routing music through WebAudio
// sidesteps that whole class of <audio>-element quirks (autoplay policy
// differences, protocol range-request handling) since it's the exact same
// pathway already proven to work for SFX everywhere.
let musicBuffer: AudioBuffer | null = null;
let musicLoadPromise: Promise<void> | null = null;
let musicSource: AudioBufferSourceNode | null = null;
let musicGain: GainNode | null = null;

// New (not in the original) — Phase 5 Step 5.2. Silences SFX and music;
// haptics is a separate channel and unaffected.
export function setMuted(next: boolean): void {
  muted = next;
  if (musicGain) musicGain.gain.value = muted ? 0 : MUSIC_VOLUME;
}

export function isMuted(): boolean {
  return muted;
}

function loadMusicBuffer(): Promise<void> {
  if (!actx) return Promise.resolve();
  if (musicBuffer) return Promise.resolve();
  if (!musicLoadPromise) {
    const ctx = actx;
    musicLoadPromise = fetch(MUSIC_SRC)
      .then((r) => r.arrayBuffer())
      .then((data) => ctx.decodeAudioData(data))
      .then((buf) => {
        musicBuffer = buf;
      })
      .catch(() => {
        // Matches the original's tolerance for audio failures — never
        // throw into the input/render loop over a missing/undecodable file.
      });
  }
  return musicLoadPromise;
}

function startMusicPlayback(): void {
  if (!actx || !musicBuffer || musicSource) return; // not ready, or already playing
  const source = actx.createBufferSource();
  source.buffer = musicBuffer;
  source.loop = true;
  const gain = actx.createGain();
  gain.gain.value = muted ? 0 : MUSIC_VOLUME;
  source.connect(gain).connect(actx.destination);
  source.start(0);
  musicSource = source;
  musicGain = gain;
}

// Ideally called from a user-gesture handler — a context *created* outside
// one starts "suspended" and browsers block AudioContext creation/resume
// otherwise. Matches the original's ensureAudio() calls sprinkled across
// keydown/touchstart/mousedown/click (vortex.html:345, 536, 555, 591, 626).
// Also starts the background music loop, once — it plays continuously and
// uninterrupted for the rest of the session once started, with no
// per-game-state pausing.
export function ensureAudio(): void {
  if (!actx) {
    try {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctor) actx = new Ctor();
    } catch {
      // matches the original's silent try/catch (vortex.html:345)
    }
  }
  if (!actx) return;
  // A context created without a gesture (the mount-time autoplay attempt in
  // initMusicAutoplay below) comes up "suspended" and stays silent until
  // resumed. Re-attempting resume() on every call — including from the
  // first-gesture fallback listener — is what actually recovers it once a
  // real gesture is available.
  if (actx.state === 'suspended') {
    void actx.resume();
  }
  if (!musicBuffer) {
    void loadMusicBuffer().then(startMusicPlayback);
  } else if (!musicSource) {
    startMusicPlayback();
  }
}

let autoplayInitialized = false;

// Called once on app mount (App.tsx) so music starts as close to "the
// splash screen has loaded" as the browser's autoplay policy allows:
// attempt it immediately (succeeds in contexts without a strict per-gesture
// policy — e.g. some embedded webviews, or a return visit with an
// established media-engagement score), and if that's blocked, fall back to
// the very first tap/click/keypress anywhere on the page — not gated behind
// actually pressing "start a run" — since ensureAudio()'s resume() above
// can then recover the suspended context.
export function initMusicAutoplay(): void {
  if (autoplayInitialized) return;
  autoplayInitialized = true;
  ensureAudio();
  const onFirstGesture = () => ensureAudio();
  window.addEventListener('pointerdown', onFirstGesture, { once: true });
  window.addEventListener('keydown', onFirstGesture, { once: true });
}

function beep(freq: number, dur: number, type: OscillatorType, gain: number, sweep?: number): void {
  if (!actx || muted) return;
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
  powerup: () => beep(900, 0.12, 'sine', 0.1, 1400),
  // Distinct bright two-tone rising chime — unlike zap's sawtooth sweep or
  // powerup's single sine ping — so a shield-save reads as a distinct,
  // positive event rather than another hit/powerup blip.
  shieldsave: () => {
    beep(700, 0.1, 'triangle', 0.14, 1100);
    setTimeout(() => beep(1000, 0.15, 'triangle', 0.16, 1600), 90);
  },
};

// Haptics is new (not in the original), but reuses this same event drain —
// only the events with real tactile weight get an impact.
const HAPTICS_FOR_EVENT: Partial<Record<EventName, ImpactStyle>> = {
  hit: 'light',
  death: 'heavy',
  zap: 'medium',
  powerup: 'light',
  shieldsave: 'medium',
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

const HIT_EVENT_CODE = EVENT_NAMES.indexOf('hit');

// Used by GameCanvas.tsx to trigger Phase 5's hit-stop (brief real-time
// freeze) — kept here so the EngineEvent-code encoding stays in one place.
export function containsHitEvent(codes: Uint8Array): boolean {
  return codes.includes(HIT_EVENT_CODE);
}
