import { load, type Store } from '@tauri-apps/plugin-store';
import type { PlatformStorage } from './storage';

// Lazily memoized: the store file is only opened once, on first use.
let storePromise: Promise<Store> | null = null;
function getStore(): Promise<Store> {
  if (!storePromise) storePromise = load('store.json', { autoSave: true });
  return storePromise;
}

export const tauriStorage: PlatformStorage = {
  async get<T>(key: string): Promise<T | null> {
    const store = await getStore();
    const value = await store.get<T>(key);
    return value ?? null;
  },
  async set<T>(key: string, value: T): Promise<void> {
    const store = await getStore();
    await store.set(key, value);
  },
};
