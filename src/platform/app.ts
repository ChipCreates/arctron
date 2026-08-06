export interface PlatformApp {
  // False in a browser/PWA tab — there's no window for us to close, and a
  // page can't force-close its own tab, so no "quit" affordance is shown.
  canQuit: boolean;
  quit(): void;
  // Android hardware/gesture back button. No-ops on the web build (the
  // browser owns back navigation there). Returns an unsubscribe function.
  onBackButton(handler: () => void): () => void;
}
