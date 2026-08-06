import { getCurrentWindow } from '@tauri-apps/api/window';
import { onBackButtonPress } from '@tauri-apps/api/app';
import type { PlatformApp } from './app';

export const tauriApp: PlatformApp = {
  canQuit: true,
  quit() {
    void getCurrentWindow().close();
  },
  onBackButton(handler) {
    let unregister: (() => void) | null = null;
    let cancelled = false;
    void onBackButtonPress(() => handler()).then((listener) => {
      if (cancelled) {
        void listener.unregister();
        return;
      }
      unregister = () => void listener.unregister();
    });
    return () => {
      cancelled = true;
      unregister?.();
    };
  },
};
