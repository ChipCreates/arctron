import type { PlatformApp } from './app';

export const webApp: PlatformApp = {
  canQuit: false,
  quit() {},
  onBackButton() {
    return () => {};
  },
};
