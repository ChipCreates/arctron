import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import wasm from "vite-plugin-wasm";
import topLevelAwait from "vite-plugin-top-level-await";
import { VitePWA } from "vite-plugin-pwa";

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [
    wasm(),
    topLevelAwait(),
    react(),
    VitePWA({
      registerType: "autoUpdate",
      // The WASM engine is the one asset default globPatterns wouldn't
      // catch (js/css/html only) — without it, an installed PWA could load
      // a stale-cached shell that fetches a since-removed .wasm build.
      workbox: {
        globPatterns: ["**/*.{js,css,html,wasm,png,svg,ico}"],
      },
      manifest: {
        name: "Arctron",
        short_name: "Arctron",
        description: "Arctron — an original vector tube shooter",
        // A tube shooter reads better in landscape and benefits from every
        // pixel — no browser chrome, no OS-locked rotation.
        display: "fullscreen",
        orientation: "landscape",
        background_color: "#000000",
        theme_color: "#000000",
        icons: [
          { src: "pwa-192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "pwa-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
    }),
  ],

  // Needed for vite-plugin-wasm/top-level-await: the default target list
  // includes browsers old enough to need top-level-await downleveled, which
  // esbuild can't always do. Our real targets (Tauri's bundled webview,
  // Android's system WebView, a modern PWA browser) are all far newer than
  // that, so target natively-supporting engines instead.
  build: {
    target: "es2022",
  },

  test: {
    environment: "node",
    include: ["src/**/*.spec.ts"],
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
