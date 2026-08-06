import { impactFeedback } from '@tauri-apps/plugin-haptics';
import type { PlatformHaptics } from './haptics';

// Desktop targets have no haptics:default capability grant (mobile.json
// scopes the plugin to android/iOS) — the underlying invoke would just
// reject there, which is why this stays fire-and-forget rather than
// awaited/surfaced to callers.
export const tauriHaptics: PlatformHaptics = {
  impact(style) {
    void impactFeedback(style);
  },
};
