// Save-data shape and generic storage interface. Per AGENTS.md's
// save-versioning rule, every payload written to disk carries a `version`
// field.

export interface SaveDataV1 {
  version: 1;
  highScore: number;
  muted: boolean;
}

export type SaveData = SaveDataV1;

export const SAVE_KEY = 'arctron-save';

export const DEFAULT_SAVE_DATA: SaveDataV1 = {
  version: 1,
  highScore: 0,
  muted: false,
};

// Merges a loaded (possibly partial — e.g. a save written before `muted`
// existed) payload over the current defaults, so a missing field falls
// back rather than crashing or reading as `undefined`. There's only been
// version 1 so far, so this is the whole of the forward-compatible load
// logic for now; a real migration step (version 1 -> 2) would slot in here
// once a breaking shape change actually happens.
export function normalizeSaveData(loaded: Partial<SaveData> | null): SaveDataV1 {
  return { ...DEFAULT_SAVE_DATA, ...loaded, version: 1 };
}

export interface PlatformStorage {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T): Promise<void>;
}
