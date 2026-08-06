// Local-only meta-progression (no network, per AGENTS.md). Rust owns the
// current run's truth (score, level, combo, per-run counters) and exposes
// it via getters/events; this module owns cross-run aggregation and
// persistence, mirroring how App.tsx already handles highScores.
//
// Structured as a plain stateful module (module-level state, no React),
// the same style as audio.ts.
import type { PlatformStorage } from './storage';
import { todayDateKey } from './dailySeed';

export type AchievementId =
  | 'first_blood'
  | 'survivor'
  | 'deep_runner'
  | 'chain_reaction'
  | 'zap_hoarder'
  | 'warden_breaker'
  | 'power_player'
  | 'untouchable'
  | 'high_roller'
  | 'legend'
  | 'iron_will'
  | 'creature_of_habit';

export interface AchievementDef {
  id: AchievementId;
  name: string;
  description: string;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first_blood', name: 'First Blood', description: 'Destroy your first enemy.' },
  { id: 'survivor', name: 'Survivor', description: 'Reach level 5 in a single run.' },
  { id: 'deep_runner', name: 'Deep Runner', description: 'Reach level 10 in a single run.' },
  { id: 'chain_reaction', name: 'Chain Reaction', description: 'Hit a x5 combo multiplier.' },
  { id: 'zap_hoarder', name: 'Zap Hoarder', description: 'Clear a level without using a zap.' },
  { id: 'warden_breaker', name: 'Warden Breaker', description: 'Destroy 10 Wardens (lifetime).' },
  { id: 'power_player', name: 'Power Player', description: 'Collect 5 power-ups in a single run.' },
  { id: 'untouchable', name: 'Untouchable', description: 'Clear a level without taking damage.' },
  { id: 'high_roller', name: 'High Roller', description: 'Score 25,000 points in a single run.' },
  { id: 'legend', name: 'Legend', description: 'Score 100,000 points in a single run.' },
  { id: 'iron_will', name: 'Iron Will', description: 'Reach level 5 on Insane difficulty.' },
  { id: 'creature_of_habit', name: 'Creature of Habit', description: 'Play the Daily Challenge on 7 different days.' },
];

export const ACHIEVEMENTS_KEY = 'arctron-achievements';

export interface AchievementSaveV1 {
  version: 1;
  unlocked: Partial<Record<AchievementId, string>>; // id -> ISO unlock timestamp
  lifetimeWardensKilled: number;
  dailyPlayDates: string[]; // distinct YYYY-MM-DD, deduped
}

export const DEFAULT_ACHIEVEMENT_SAVE: AchievementSaveV1 = {
  version: 1,
  unlocked: {},
  lifetimeWardensKilled: 0,
  dailyPlayDates: [],
};

export function normalizeAchievementSave(loaded: Partial<AchievementSaveV1> | null): AchievementSaveV1 {
  return {
    ...DEFAULT_ACHIEVEMENT_SAVE,
    ...loaded,
    unlocked: { ...DEFAULT_ACHIEVEMENT_SAVE.unlocked, ...loaded?.unlocked },
    dailyPlayDates: loaded?.dailyPlayDates ?? [],
    version: 1,
  };
}

// Event codes, matching engine/src/entities.rs's EngineEvent discriminant
// order exactly (same encoding World::take_events() uses for audio.ts).
const HIT_CODE = 1;
const ZAP_CODE = 4;
const LEVEL_CODE = 5;
const DEATH_CODE = 3;

let save: AchievementSaveV1 = { ...DEFAULT_ACHIEVEMENT_SAVE, unlocked: {}, dailyPlayDates: [] };
let storageRef: PlatformStorage | null = null;

// Session-scoped trackers, reset per level boundary (Play-entry or each
// Level event) — not persisted, only used to evaluate zap_hoarder/untouchable.
let zapsUsedThisLevel = 0;
let deathsThisLevel = 0;
let peakComboMultiplier = 1;

export function initAchievements(storage: PlatformStorage): Promise<AchievementSaveV1> {
  storageRef = storage;
  return storage.get<Partial<AchievementSaveV1>>(ACHIEVEMENTS_KEY).then((loaded) => {
    save = normalizeAchievementSave(loaded);
    return save;
  });
}

function persist(): void {
  void storageRef?.set<AchievementSaveV1>(ACHIEVEMENTS_KEY, save);
}

function unlock(id: AchievementId, out: AchievementId[]): void {
  if (save.unlocked[id]) return;
  save.unlocked = { ...save.unlocked, [id]: new Date().toISOString() };
  out.push(id);
}

export function isUnlocked(id: AchievementId): boolean {
  return Boolean(save.unlocked[id]);
}

export function unlockedAt(id: AchievementId): string | undefined {
  return save.unlocked[id];
}

// Shallow copy for UI consumption (AchievementsOverlay) — call after any
// record* call to pick up newly-unlocked entries.
export function getUnlockedSnapshot(): Partial<Record<AchievementId, string>> {
  return { ...save.unlocked };
}

// Reset the per-level trackers — call on Play-entry and after every Level event.
export function resetLevelTrackers(): void {
  zapsUsedThisLevel = 0;
  deathsThisLevel = 0;
}

// Called from GameCanvas.tsx right next to the existing drainEvents() call,
// with the same per-frame event code array.
export function recordEvents(codes: Uint8Array): AchievementId[] {
  const unlocked: AchievementId[] = [];
  let sawLevelEvent = false;
  for (const code of codes) {
    if (code === HIT_CODE) unlock('first_blood', unlocked);
    if (code === ZAP_CODE) zapsUsedThisLevel += 1;
    if (code === DEATH_CODE) deathsThisLevel += 1;
    if (code === LEVEL_CODE) sawLevelEvent = true;
  }
  if (sawLevelEvent) {
    if (zapsUsedThisLevel === 0) unlock('zap_hoarder', unlocked);
    if (deathsThisLevel === 0) unlock('untouchable', unlocked);
    resetLevelTrackers();
  }
  if (unlocked.length > 0) persist();
  return unlocked;
}

// Called at the existing ~10Hz HUD-throttle point in GameCanvas.tsx.
export function recordTick(comboMultiplier: number): AchievementId[] {
  peakComboMultiplier = Math.max(peakComboMultiplier, comboMultiplier);
  const unlocked: AchievementId[] = [];
  if (peakComboMultiplier >= 5) unlock('chain_reaction', unlocked);
  if (unlocked.length > 0) persist();
  return unlocked;
}

// Called from App.tsx at the moment a run actually starts.
export function recordRunStart(dailyMode: boolean): AchievementId[] {
  peakComboMultiplier = 1;
  resetLevelTrackers();
  const unlocked: AchievementId[] = [];
  if (dailyMode) {
    const today = todayDateKey();
    if (!save.dailyPlayDates.includes(today)) {
      save.dailyPlayDates = [...save.dailyPlayDates, today];
    }
    if (save.dailyPlayDates.length >= 7) unlock('creature_of_habit', unlocked);
    persist();
  }
  return unlocked;
}

interface RunEndHud {
  score: number;
  level: number;
  wardensKilledThisRun: number;
  powerUpsCollectedThisRun: number;
}

// Called from App.tsx's existing game-over effect, alongside the highScores update.
export function recordRunEnd(hud: RunEndHud, difficulty: 'casual' | 'classic' | 'insane'): AchievementId[] {
  const unlocked: AchievementId[] = [];
  if (hud.level >= 5) unlock('survivor', unlocked);
  if (hud.level >= 10) unlock('deep_runner', unlocked);
  if (hud.score >= 25000) unlock('high_roller', unlocked);
  if (hud.score >= 100000) unlock('legend', unlocked);
  if (hud.level >= 5 && difficulty === 'insane') unlock('iron_will', unlocked);
  if (hud.powerUpsCollectedThisRun >= 5) unlock('power_player', unlocked);

  save.lifetimeWardensKilled += hud.wardensKilledThisRun;
  if (save.lifetimeWardensKilled >= 10) unlock('warden_breaker', unlocked);

  persist();
  return unlocked;
}
