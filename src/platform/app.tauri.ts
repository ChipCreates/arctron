import { exit } from '@tauri-apps/plugin-process';
import { onBackButtonPress } from '@tauri-apps/api/app';
import type { PlatformApp } from './app';

export const tauriApp: PlatformApp = {
  canQuit: true,
  quit() {
    // WebviewWindow.close() only closes the window/webview — on Android
    // that doesn't reliably end the app the way a "Quit" button implies.
    // plugin-process's exit() calls std::process::exit directly, which
    // actually terminates the process on every platform.
    void exit(0);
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
