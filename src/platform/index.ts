// Selection point for the storage/haptics platform split — every consumer
// imports storage/haptics from here, never reaching into the .tauri.ts/
// .web.ts backends directly.
import { isTauri } from '@tauri-apps/api/core';
import { tauriStorage } from './storage.tauri';
import { webStorage } from './storage.web';
import { tauriHaptics } from './haptics.tauri';
import { webHaptics } from './haptics.web';
import type { PlatformStorage } from './storage';
import type { PlatformHaptics } from './haptics';

export const storage: PlatformStorage = isTauri() ? tauriStorage : webStorage;
export const haptics: PlatformHaptics = isTauri() ? tauriHaptics : webHaptics;

export * from './storage';
export * from './haptics';
