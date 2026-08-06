// Selection point for the storage/haptics platform split — every consumer
// imports storage/haptics from here, never reaching into the .tauri.ts/
// .web.ts backends directly.
import { isTauri } from '@tauri-apps/api/core';
import { tauriStorage } from './storage.tauri';
import { webStorage } from './storage.web';
import { tauriHaptics } from './haptics.tauri';
import { webHaptics } from './haptics.web';
import { tauriApp } from './app.tauri';
import { webApp } from './app.web';
import type { PlatformStorage } from './storage';
import type { PlatformHaptics } from './haptics';
import type { PlatformApp } from './app';

export const storage: PlatformStorage = isTauri() ? tauriStorage : webStorage;
export const haptics: PlatformHaptics = isTauri() ? tauriHaptics : webHaptics;
export const appControl: PlatformApp = isTauri() ? tauriApp : webApp;

export * from './storage';
export * from './haptics';
export * from './app';
