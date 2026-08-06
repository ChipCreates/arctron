// Save-data shape and generic storage interface. Per AGENTS.md's
// save-versioning rule, every payload written to disk carries a `version`
// field; forward-compatible load logic for later versions lands in Phase 5
// alongside the first feature (persistent high score) that actually reads
// and writes it — this phase only builds and verifies the plumbing.

export interface SaveDataV1 {
  version: 1;
  highScore: number;
}

export type SaveData = SaveDataV1;

export const SAVE_KEY = 'vortex-save';

export interface PlatformStorage {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T): Promise<void>;
}
