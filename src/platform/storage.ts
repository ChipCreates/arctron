// Save-data shape and generic storage interface. Per AGENTS.md's
// save-versioning rule, every payload written to disk carries a `version`
// field.

export type DifficultyKey = 'casual' | 'classic' | 'insane';

export interface SaveDataV1 {
  version: 1;
  highScore: number;
  muted: boolean;
}

export interface SaveDataV2 {
  version: 2;
  highScores: Record<DifficultyKey, number>;
  defaultDifficulty: DifficultyKey;
  muted: boolean;
}

export type SaveData = SaveDataV2;

export const SAVE_KEY = 'arctron-save';

export const DEFAULT_SAVE_DATA: SaveDataV2 = {
  version: 2,
  highScores: { casual: 0, classic: 0, insane: 0 },
  defaultDifficulty: 'classic',
  muted: false,
};

// v1 -> v2 is an explicit migration, not silent additive-field spreading:
// an existing user's real v1 highScore would otherwise go silently
// orphaned (highScores.classic would read as 0 while the old value sits
// unused), which *looks* like a reset even though the shape change is
// additive. Pre-#5/#6 every run was implicitly "Classic" tuning, so the
// migrated value lands in the classic slot.
export function normalizeSaveData(loaded: Partial<SaveDataV1 | SaveDataV2> | null): SaveDataV2 {
  if (!loaded) {
    return { ...DEFAULT_SAVE_DATA, highScores: { ...DEFAULT_SAVE_DATA.highScores } };
  }
  if (loaded.version === 2) {
    const v2 = loaded as Partial<SaveDataV2>;
    return {
      ...DEFAULT_SAVE_DATA,
      ...v2,
      highScores: { ...DEFAULT_SAVE_DATA.highScores, ...v2.highScores },
      version: 2,
    };
  }
  const v1 = loaded as Partial<SaveDataV1>;
  return {
    ...DEFAULT_SAVE_DATA,
    highScores: { ...DEFAULT_SAVE_DATA.highScores, classic: v1.highScore ?? 0 },
    muted: v1.muted ?? DEFAULT_SAVE_DATA.muted,
    version: 2,
  };
}

// Separate, small, bounded key — not folded into SaveData since it's
// self-overwriting (one date, one score) and needs no history.
export const DAILY_KEY = 'arctron-daily-best';

export interface DailyBestV1 {
  version: 1;
  date: string;
  score: number;
}

export interface PlatformStorage {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T): Promise<void>;
}
