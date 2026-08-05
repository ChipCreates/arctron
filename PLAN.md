# Port VORTEX (vortex.html) to Rust + Tauri 2.x + React/TS — Implementation Plan

## Context

`vortex.html` is a complete, tuned, single-file Canvas2D prototype of an original vector
tube-shooter (1161 lines, no build tooling). It is the executable spec for this port — read
before writing any game-logic code, and where this plan and the file disagree, the file wins.

Business motivation: there is currently no actively maintained tube-shooter on the Android
Play Store, so a solid installable Android build is a real market opening — **Android is the
priority target**, ahead of desktop polish, if sequencing forces a tradeoff.

Non-negotiable IP hygiene in every artifact (code, comments, commits, UI copy, docs): never
"Tempest"/"superzapper"/"claw"; enemy names are **Talon** (rename internal `'chevron'` string
→ `'talon'`), **Bulwark**, **Lancer**.

Target platforms from one Tauri 2.x + React/TS codebase: Android, Linux, Windows, Web (PWA).

**Toolchain verified on this machine**: Node v26.4.0/npm 12.0.1, Rust 1.96.1, OpenJDK 17.0.19,
Android SDK at `~/Android/Sdk` with NDK 27.0.12077973, platform-tools, emulator, AVD `qm_test`
(Pixel 6 Pro, Android 16 `google_apis/x86_64`). rustup has `aarch64-linux-android`,
`armv7-linux-androideabi`, `i686-linux-android`, `x86_64-linux-android`,
`wasm32-unknown-unknown` installed. `gh` CLI 2.46.0 is installed.

**Known gaps**: Windows MSI/NSIS cannot be reliably produced from this Linux machine — Windows
packaging is a CI-only step (Phase 6). **`gh auth status` currently reports an invalid token**
for account `ChipCreates` — this blocks Task 0.1.4 below. Run `gh auth login -h github.com`
interactively (out of band, before or during Phase 0) — this session cannot complete an OAuth
device-code flow itself.

## Git & checkpoint workflow (applies to every phase below)

Per user instruction: each phase ends with a **checkpoint** before moving on. Checkpoint
procedure, run identically after every phase:

1. **Review the diff for gaps, incomplete code, mis-wiring, and code smells.** Read every
   file changed in the phase (`git diff` / `git status`), specifically checking for:
   - *Gaps*: TODOs, stubbed functions, brief requirements for this phase that were skipped.
   - *Incomplete code*: half-finished functions, unreachable/dead branches, placeholder
     returns, half-migrated logic still referencing the old `vortex.html` globals.
   - *Mis-wiring*: functions/components defined but never imported or called where expected;
     wrong props/args passed; engine state that never actually reaches the renderer or UI;
     event listeners declared but never attached; plugin registered in `Cargo.toml`/`lib.rs`
     but no capability entry (or vice versa).
   - *Code smells*: logic duplicated instead of reusing a Phase 1 engine function; React state
     driving per-frame updates (violates the no-React-per-frame-state rule from the brief);
     premature abstraction; dead code left behind from the port.
   Fix anything confirmed before proceeding — don't defer known issues to "later."
2. **Fully test the phase**:
   - `npx vitest run` — must be 100% green (from Phase 1 onward, once the suite exists).
   - The phase-specific manual verification steps listed in that phase's checkpoint below.
   - Re-run the IP-hygiene grep gate:
     `grep -riE 'tempest|superzapper|\bclaw\b' --include=*.{ts,tsx,rs,json,md,html} .`
3. **Commit**: review staged content (`git status` / `git diff --staged`) before committing —
   stage only the intended files, never a blanket `git add -A` without checking. Commit message
   describes what the phase delivered.
4. **Push** to `origin` (the private GitHub repo created in Phase 0, Task 0.1.5).
5. **Stop.** Ask via AskUserQuestion whether to continue to the next phase or pause here. Do
   not start the next phase's work until the user answers.

---

## Phase 0 — Bootstrap & scaffold

### Step 0.1 — Version control
- Task 0.1.1: `git init` in `/home/chip/Projects/vortex`.
- Task 0.1.2: Add a minimal `.gitignore` (`node_modules/`, `dist/`, `src-tauri/target/`) —
  note `src-tauri/gen/android` is **not** ignored; it's committed (see Task 0.4.3 for why).
- Task 0.1.3: First commit: `vortex.html` + `.gitignore` — "Add reference prototype."
- Task 0.1.4: **Blocked on user action** — confirm `gh auth status` is clean
  (`gh auth login -h github.com` if not) before continuing.
- Task 0.1.5: `gh repo create vortex --private --source=. --remote=origin` — creates the
  remote and wires it as `origin`. Do not push yet (nothing but the reference file exists).

### Step 0.2 — Scaffold Tauri + React + TS + Vite
- Task 0.2.1: `npm create tauri-app@latest . -- --template react-ts --manager npm` from the
  repo root. If the scaffolder refuses because the directory isn't empty (it has `vortex.html`,
  `.git`, `.gitignore`, `PLAN.md`), scaffold into a throwaway temp dir instead and merge the
  generated files up into the repo root (excluding anything that would overwrite `vortex.html`
  or `PLAN.md`) — do not delete or overwrite either of those files.
- Task 0.2.2: `npm install`.
- Task 0.2.3: `npm install -D vitest jsdom vite-plugin-pwa`.
- Task 0.2.4: Expand `.gitignore` for the newly-scaffolded structure (`dist/`,
  `src-tauri/target/`, standard Vite/Node entries) — confirm `src-tauri/gen/android` stays
  tracked, not ignored.

### Step 0.3 — Project identity
- Task 0.3.1: Set `identifier` in `src-tauri/tauri.conf.json` to `com.chipspencercreations.vortex`.
- Task 0.3.2: Set the app/product name to `VORTEX` in `tauri.conf.json`.

### Step 0.4 — Android init & orientation
- Task 0.4.1: `npx tauri android init` — generates `src-tauri/gen/android/`.
- Task 0.4.2: Edit `src-tauri/gen/android/app/src/main/AndroidManifest.xml`, set
  `android:screenOrientation="fullSensor"` on the main activity, with an inline comment
  explaining why (the engine's anisotropic tube sizing supports both orientations live; do not
  lock to landscape). This is a manual edit that a future `rm -rf gen && android init` would
  silently wipe.
- Task 0.4.3: `git add` and commit `src-tauri/gen/android` deliberately (rather than
  gitignoring generated code, as most Tauri templates default to) specifically so the manifest
  orientation edit from 0.4.2 is version-controlled and can't be silently lost.

### Step 0.5 — Local verification (placeholder screen only, no game logic yet)
- Task 0.5.1: `npm run tauri dev` — confirm a placeholder window opens on Linux.
- Task 0.5.2: `npm run tauri build` — confirm a binary/AppImage is produced and runs standalone.
- Task 0.5.3: Start the emulator (`~/Android/Sdk/emulator/emulator -avd qm_test &`), then
  `npm run tauri android dev` — confirm the placeholder installs and launches on it.
- Task 0.5.4: `npx vite dev` — confirm the placeholder loads in a desktop browser; then
  `npx vite build && npx vite preview` — confirm the production web build also works.

### Checkpoint 0
Run the standard checkpoint procedure above. Manual verification for this phase = all four
Task 0.5.x targets render a placeholder screen without errors. Commit message: "Phase 0:
scaffold Tauri+React+TS project, Android init, verified on Linux/Android/Web." Push, stop, ask.

---

## Phase 1 — Port the engine (`/src/engine`, framework-agnostic TS)

### Step 1.1 — Project structure
- Task 1.1.1: Create `src/engine/` with `tube.ts`, `entities.ts`, `game.ts`, and
  `src/engine/__tests__/`.

### Step 1.2 — `tube.ts`
- Task 1.2.1: Port `shapeMul(shape, angle)` (vortex.html:373–387).
- Task 1.2.2: Port `shapeExtent(shape)` with its cache (vortex.html:394–406).
- Task 1.2.3: Port `availablePlayArea()` (vortex.html:411–420) — note its `isTouch`/`W`/`H`
  dependencies need to become explicit parameters or an injected context, since the engine is
  framework/DOM-agnostic (no implicit `window` reads inside `/engine`).
- Task 1.2.4: Port the `Tube` class verbatim — `layout()`, `cornerAngle()`, `corner()`,
  `laneMid()`, `wrap()` (vortex.html:422–468). Preserve the anisotropic `rNearX/Y`/`rFarX/Y`
  split and the `maxStretch = 1.55` clamp exactly.

### Step 1.3 — `entities.ts`
- Task 1.3.1: Define TS types: `Player`, `Enemy` (type union `'talon' | 'bulwark' | 'lancer'`
  — **not** `'chevron'`), `Bullet`, `Spike`, `Particle`, `GameState`.
- Task 1.3.2: Port `newGame()` (vortex.html:476–501) and `initStars()` (vortex.html:522–527).
- Task 1.3.3: Port `setupLevel(g, n)` (vortex.html:503–520).
- Task 1.3.4: Port `spawnEnemy()` (vortex.html:726–740), using `'talon'` as the roll-default
  type instead of `'chevron'`.

### Step 1.4 — `game.ts`
- Task 1.4.1: Port the `STATE` enum and `update(dt)` skeleton (vortex.html:473, 745–759).
- Task 1.4.2: Port shake/flash/invuln decay and input-driven `fLane` movement
  (vortex.html:761–777) — engine takes movement intent (`dir: -1|0|1`, or a raw `fLane` delta)
  as a parameter; it does not read `keys{}` globals directly.
- Task 1.4.3: Port bullet advance, enemy climb/rim/planted state machine including the Bulwark
  split and Lancer plant behavior (vortex.html:781–827), using `'talon'` for spawned splits.
- Task 1.4.4: Port bullet-vs-enemy collision **before** bullet-vs-spike collision, preserving
  exact loop order and filter timing (vortex.html:830–860). Add a one-line comment restating
  why the order matters (planted Lancer sits at its own spike tip).
- Task 1.4.5: Port spawn-timer logic and the level-complete → `TRANS` state transition,
  including next-tube precomputation (vortex.html:864–882).
- Task 1.4.6: Port particle aging/filtering (vortex.html:884–888).
- Task 1.4.7: Port `tryFire()`, `tryFire_throttled()` (vortex.html:672–677, 891–895),
  `doZap()` (vortex.html:679–692), `spawnBurst()` (vortex.html:694–703), `killPlayer()`
  (vortex.html:705–721) — `killPlayer`'s `setTimeout` respawn needs to become an
  engine-internal timer field ticked by `dt` (e.g. `respawnTimer`), not a real `setTimeout`,
  so the engine stays free of browser globals and is deterministic under test.

### Step 1.5 — Rename sweep
- Task 1.5.1: `grep -rn "chevron"` across everything ported so far — zero results expected;
  fix any stragglers.

### Step 1.6 — Unit tests
- Task 1.6.1: Vitest config: `test: { environment: 'node' }` for `src/engine` (no DOM needed).
- Task 1.6.2: `makeState()` fixture builder in `__tests__/` producing a minimal valid
  `GameState` (small `Tube`, empty arrays, player at lane 0).
- Task 1.6.3: Test — bullet-vs-enemy resolves before bullet-vs-spike: planted Lancer at
  `z=0.5`, bullet at `z=0.47` on the same lane, spike at `tipZ=0.5` on that lane. Assert the
  Lancer dies, `spikes[lane].tipZ` is unchanged, score increased.
- Task 1.6.4: Test — Lancer plants instead of dying: climbing Lancer driven to `z<=0`. Assert
  `state === 'planted'`, `dead` falsy.
- Task 1.6.5: Test — Bulwark reaching rim scores nothing and splits into two Talons: climbing
  Bulwark driven to `z<=0`. Assert score/`killsThisLevel` unchanged, exactly two `'talon'`
  entities exist, no `'bulwark'` remains.
- Task 1.6.6: Test — anisotropic tube layout: call `Tube.layout()` with a wide (landscape) and
  a tall (portrait) `availablePlayArea`, assert `rNearX !== rNearY` in both and that neither
  axis exceeds `maxStretch` of the other's implied base radius.
- Task 1.6.7: Test — `fLane` continuity: apply a sequence of small deltas and assert `fLane`
  accumulates exactly (mod `n`), with `lane === round(fLane)` at every step — guards against
  any regression to whole-lane snapping.

### Checkpoint 1
Standard checkpoint procedure. Manual verification = `npx vitest run` all green (5 tests
minimum from 1.6.3–1.6.7). Commit message: "Phase 1: port engine (tube, entities, game state)
with regression tests for preserved behaviors." Push, stop, ask.

---

## Phase 2 — Canvas + render loop

### Step 2.1 — `GameCanvas.tsx` shell
- Task 2.1.1: `useRef<HTMLCanvasElement>`, mount-time DPR-aware resize (port
  vortex.html:325–336), `resize`/`orientationchange` listeners.
- Task 2.1.2: `requestAnimationFrame` loop declared **outside** React's render cycle
  (component-scoped closure or a module-level engine instance) — port the `loop(now)` shape
  (vortex.html:1142–1156): clamp `dt`, call `tube.layout()`, `update(dt)`, `render()`.

### Step 2.2 — `render.ts`
- Task 2.2.1: Port `drawGlowLine`, `scaledCorner` (vortex.html:900–916).
- Task 2.2.2: Port `drawTubeWireframe` (vortex.html:918–963).
- Task 2.2.3: Port `drawEnemy` (vortex.html:1088–1108), using the `'talon'` type check.
- Task 2.2.4: Port `drawPlayer` (vortex.html:1110–1137).
- Task 2.2.5: Port `drawTransition` (vortex.html:1049–1086), preserving the two-phase
  timing and 4-echo-copy trail exactly.
- Task 2.2.6: Port the top-level `render()` composite (vortex.html:965–1038): background/stars,
  state dispatch to `drawTransition` vs normal frame, shake offset, zap flash overlay.

### Step 2.3 — Wire engine to renderer
- Task 2.3.1: Instantiate a `newGame()`, call `startGame()`-equivalent, confirm the wired loop
  renders the tube/player/enemies at a stable frame rate with no React involvement per frame.

### Step 2.4 — HUD (throttled React state)
- Task 2.4.1: `Hud.tsx` subscribes to score/level/zap/lives via a push-on-change mechanism
  (engine calls a callback only when a HUD value actually changes, or a ~4–10Hz sampled
  `setState`) — never a per-frame `setState`.

### Step 2.5 — Overlays
- Task 2.5.1: `StartScreen.tsx` / `GameOverOverlay.tsx` porting `#overlay` markup/behavior
  (vortex.html:298–305, 655–660).

### Checkpoint 2
Standard checkpoint procedure. Manual verification = visually confirm, on the Linux dev build,
that the tube renders, player token tracks keyboard/mouse input, enemies spawn/climb, and the
level-transition fly-through plays correctly end to end at least once. Commit: "Phase 2: canvas
render loop and HUD, engine wired to Canvas2D renderer." Push, stop, ask.

---

## Phase 3 — Input layer

### Step 3.1 — `src/platform/input.ts` interface
- Task 3.1.1: Define an interface the engine consumes (e.g. `{ dir: -1|0|1, fLaneDelta: number,
  firing: boolean, zapQueued: boolean }` sampled once per frame).

### Step 3.2 — Keyboard source
- Task 3.2.1: Port arrow/A-D/space/shift handling (vortex.html:535–543, 770–779).

### Step 3.3 — Swipe pad (verbatim port)
- Task 3.3.1: `TouchControls.tsx` — port `PX_PER_LANE`, `rotateByPixels`, `padStart`/`padMove`,
  touch-identifier tracking for multitouch safety, mouse fallback (vortex.html:566–624)
  unchanged in constants and math.

### Step 3.4 — Mouse source
- Task 3.4.1: Confirmed as part of 3.3 (shared relative-delta model, vortex.html:619–623).

### Step 3.5 — Gamepad source (new, not in original)
- Task 3.5.1: Poll `navigator.getGamepads()` once per frame inside the RAF loop, map stick/
  d-pad to the same `dir`/`fLaneDelta` model as keyboard/swipe.

### Step 3.6 — Wire sources into the engine
- Task 3.6.1: All sources feed one merged input snapshot per frame into `update(dt)`.

### Checkpoint 3
Standard checkpoint procedure. Manual verification = on Linux, confirm keyboard, mouse-drag,
and a connected gamepad (if available; note as skipped if no gamepad is present on this
machine) all move the player token; on the Android emulator, confirm swipe-pad drag does the
same. Commit: "Phase 3: input layer — keyboard, swipe/mouse, gamepad." Push, stop, ask.

---

## Phase 4 — Platform abstraction (`/src/platform`)

### Step 4.1 — Storage
- Task 4.1.1: `npm run tauri add store` (installs `@tauri-apps/plugin-store` +
  `tauri-plugin-store` crate, registers it in `Cargo.toml`/`lib.rs`).
- Task 4.1.2: `storage.ts` interface (`get`/`set`), `storage.web.ts` (`localStorage`),
  `storage.tauri.ts` (`@tauri-apps/plugin-store`, lazy-memoized `load('store.json')`).

### Step 4.2 — Haptics
- Task 4.2.1: `npm run tauri add haptics` (installs `@tauri-apps/plugin-haptics` +
  `tauri-plugin-haptics` crate).
- Task 4.2.2: `haptics.ts` interface, `haptics.web.ts` (`navigator.vibrate()`, PWA fallback
  only), `haptics.tauri.ts` (plugin's vibrate/impact calls).

### Step 4.3 — Audio
- Task 4.3.1: Port the synthesized-SFX WebAudio module unchanged (vortex.html:344–366) —
  single implementation, no `.tauri.ts`/`.web.ts` split needed (works identically in both).

### Step 4.4 — Selection point
- Task 4.4.1: `src/platform/index.ts` — `isTauri()` from `@tauri-apps/api/core` selects
  `tauriStorage`/`webStorage` and `tauriHaptics`/`webHaptics`; every consumer imports only from
  this file, never reaching into `.tauri.ts`/`.web.ts` directly.

### Step 4.5 — Capabilities
- Task 4.5.1: Add `src-tauri/capabilities/*.json` entries for `store:default` and
  `haptics:default`, scoping haptics to `"platforms": ["android"]`.

### Checkpoint 4 — End-of-port acceptance bar
Standard checkpoint procedure, plus explicitly verify every item below before proceeding to
polish (Phase 5):
- [ ] Side-by-side match against `vortex.html` for enemy behavior, scoring, transition
      animation, swipe responsiveness.
- [ ] All 7 preserved-logic items intact; all Phase 1 unit tests still passing.
- [ ] Portrait + landscape on the `qm_test` Android emulator, no shape clipping.
- [ ] Linux desktop build runs.
- [ ] Web build runs in a browser.
- [ ] Windows: explicitly logged as unverified locally, deferred to Phase 6 CI (not silently
      skipped).
- [ ] IP-hygiene grep gate clean.
Commit: "Phase 4: platform abstraction — storage, haptics, audio. End of core port." Push,
stop, ask.

---

## Phase 5 — Polish

### Step 5.1 — Persistent high score
- Task 5.1.1: On game over, compare/write `highScore` via `platform/storage`.

### Step 5.2 — Mute/volume toggle
- Task 5.2.1: Settings-backed mute flag gating `sfx`/music output; UI toggle on HUD or overlay.

### Step 5.3 — Pause
- Task 5.3.1: Manual pause button/key.
- Task 5.3.2: Replace the prototype's incomplete `PAUSED_BY_VIS` stub (vortex.html:639–641)
  with real pause-on-visibility/focus-loss and resume handling.

### Step 5.4 — Hit-stop
- Task 5.4.1: ~40ms frame freeze + small flash on enemy kills.

### Step 5.5 — Haptics wiring
- Task 5.5.1: Trigger `platform/haptics` on hits and death.

### Step 5.6 — Title screen score display
- Task 5.6.1: Show last score + best score on the start overlay.

### Checkpoint 5
Standard checkpoint procedure. Manual verification = play a full session, confirm high score
persists across an app restart, mute silences all audio, pause works both manually and on
tab/app-switch, hit-stop and haptics fire on kills. Commit: "Phase 5: polish — persistence,
mute, pause, hit-stop, haptics, title screen scores." Push, stop, ask.

---

## Phase 6 — Platform packaging

### Step 6.1 — Android
- Task 6.1.1: App icon set, splash screen.

### Step 6.2 — Linux
- Task 6.2.1: Configure `tauri.conf.json` bundle targets for AppImage and/or `.deb`; build and
  smoke-test the artifact.

### Step 6.3 — Web
- Task 6.3.1: `vite-plugin-pwa` config (`display: 'fullscreen'`, `orientation: 'landscape'`,
  icons at 192/512/maskable); confirm installability in a browser.

### Step 6.4 — Windows (CI-only)
- Task 6.4.1: Add a `windows-latest` GitHub Actions job using `tauri-action` to produce
  NSIS/MSI bundles. This step's "test" is a green CI run, not local execution — Windows
  packaging is not achievable on this machine (see Context).

### Checkpoint 6
Standard checkpoint procedure. Manual verification = Linux and Web artifacts installable
locally; Android icons/splash visible on the emulator; Windows checked via a green GitHub
Actions run (link the run in the commit message or PR, since it can't be verified locally).
Commit: "Phase 6: platform packaging — Android/Linux/Web bundles, Windows via CI." Push, stop,
ask.

---

## Phase 7 — Stretch (only after 0–6 solid)

### Step 7.1 — Procedural music bed
### Step 7.2 — Difficulty/content curve pass
### Step 7.3 — Privacy-respecting session analytics
### Step 7.4 — Full CI build matrix (extend the Phase 6 Windows job to Linux/Android/Web)

### Checkpoint 7
Standard checkpoint procedure, scoped to whichever stretch items were actually done in this
pass (they may be tackled independently rather than all at once — checkpoint each one
separately if so). Push, stop, ask.
