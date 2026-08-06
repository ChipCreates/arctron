import type { ImpactStyle, PlatformHaptics } from './haptics';

// PWA-only fallback; most desktop/Android browsers without navigator.vibrate
// just silently no-op here, which is the correct behavior for haptics.
const DURATION_MS: Record<ImpactStyle, number> = { light: 10, medium: 20, heavy: 35 };

export const webHaptics: PlatformHaptics = {
  impact(style) {
    navigator.vibrate?.(DURATION_MS[style]);
  },
};
