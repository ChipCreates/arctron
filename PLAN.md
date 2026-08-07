# Port ARCTRON (vortex.html) to Rust + Tauri 2.x + React/TS — Implementation Plan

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
`wasm32-unknown-unknown` installed. `gh` CLI 2.46.0 is installed. `wasm-pack` is **not** yet
installed (needed as of the Phase 1 revision below).

**Known gaps**: Windows MSI/NSIS cannot be reliably produced from this Linux machine — Windows
packaging is a CI-only step (Phase 6).

## Architecture revision: Rust/WASM engine (supersedes the original TS-engine design)

The user authored `AGENTS.md` at the repo root after Phases 0–2 were already committed and
pushed (`317cd8f` scaffold, `6bcc22a` TS engine port, `b663a7f` canvas/render loop), establishing
a standing architecture for a planned *series* of games on this stack: React for UI/wrapper
only, Canvas for rendering only, and **Rust compiled to WebAssembly as the sole source of truth
for game simulation**, stepped on a **fixed timestep** (accumulate real elapsed time, step in
fixed increments — never simulate proportionally to frame delta).

An audit of the existing code/plan against `AGENTS.md` found this as the one hard architectural
conflict. Given the choice between keeping the TS engine, documenting a ARCTRON-specific
exception, or reworking now — **the decision was to rework now**, before starting Phase 3 (input
layer). This section (and the revised Phase 1/2 below) replaces the original all-TypeScript
engine plan. Two tradeoffs were explicitly named and accepted when making that choice:

- **Fixed-timestep vs. the `vortex.html` spec.** The original brief says to port
  `vortex.html`'s *exact* behavior, and its update loop runs on variable `dt`. A correctly
  implemented fixed-timestep accumulator (below) keeps the simulation visually/functionally
  equivalent at any display refresh rate, but individual simulation steps no longer land at the
  exact wall-clock instants the original's variable-dt loop would have used. This is a known,
  accepted deviation — not a bug to chase.
- **Web/PWA storage.** `AGENTS.md` says route saves through Tauri's filesystem, never browser
  storage — but the brief requires an installable Web/PWA target with no Tauri backend at all.
  Resolved: Tauri targets use `tauri-plugin-store` (filesystem-backed) as already planned; the
  Web-only fallback uses **IndexedDB** (not `localStorage`) — folded into Phase 4.

### The Rust/TS split

**Two separate Rust crates**, both under a new Cargo workspace at the repo root:
- `src-tauri/` (existing, unchanged in role) — native Tauri shell: window management, plugins,
  capabilities. Never touches game state.
- `engine/` (new) — the simulation crate, compiled to `wasm32-unknown-unknown` via
  `wasm-bindgen`. Loaded by the webview's JS engine directly (same on desktop, Android, and
  Web — this is why `AGENTS.md` notes JS↔WASM is in-process and doesn't go through Tauri IPC at
  all). `src-tauri` does not depend on it.

**Inside `engine/`, core logic stays plain Rust, wasm-bindgen-free.** `tube.rs`, `entities.rs`,
and `game.rs` contain the actual port — the same types and logic as the (now removed)
`src/engine/{tube,entities,game}.ts` — with zero `#[wasm_bindgen]` annotations, so they compile
and test natively via `cargo test` (fast, no WASM runtime needed for correctness tests). A thin
`World` facade in `lib.rs` is the *only* wasm-bindgen surface, exporting methods and typed-array
getters to JS.

**Entity storage stays AoS internally, exposed as SoA at the WASM boundary.** `AGENTS.md`'s
Struct-of-Arrays rule is motivated by JS-read cost and avoiding per-entity FFI calls — that's
satisfied by `lib.rs` exposing flattened `Float32Array`/`Uint8Array` views, regardless of
whether `GameState` internally holds `Vec<Enemy>` (AoS) or parallel vecs (SoA). Given this game
never has more than ~14 enemies, a handful of bullets, and small particle bursts, idiomatic
`Vec<Enemy>` internally is the pragmatic choice — full internal SoA would add real complexity
for zero measurable benefit at this scale. A deliberate reading of the rule, not a gap.

**Tube geometry lives entirely in Rust — no duplication.** `tube.rs` keeps the full
`corner()`/`laneMid()`/`shapeMul()` trig (needed internally anyway, e.g. to resolve a particle
burst's spawn position). Rather than also reconstructing that trig in TS, `World` computes and
exposes *final screen-space points* every frame — near/mid/far wireframe ring coordinates (spoke
endpoints are derivable from the near/far rings, no separate data needed), and enemy/bullet/
spike/player positions — as `Float32Array` getters. This matches `AGENTS.md`'s own routing
heuristic ("reading coordinates directly from WASM memory") more closely than exposing scalar
params would. `render.ts` becomes pure draw-call plumbing: read arrays, call `ctx.lineTo`/
`ctx.fillRect`, no projection math at all. The one thing that stays TS-side is the transition's
`scaleMul` echo-trail scaling (`x' = cx + (x-cx)*scaleMul`, needing only `cx`/`cy` scalars) —
that's not duplicated geometry, since `scaleMul` doesn't exist in the simulation at all; it's a
rendering-only animation parameter invented for the fly-through effect. The extra per-frame data
(a few hundred floats at this segment/entity count, via zero-copy typed-array views) is
negligible. During `TRANS`, `World` exposes the same ring/point getters for `old_tube` and
`next_tube` in addition to the active tube, since both need drawing simultaneously.

**Colors live entirely in Rust too — no lookup table in TS.** `World` resolves actual colors
internally and exposes packed `0xRRGGBB` values directly: `enemy_colors(): Uint32Array`,
`particle_colors(): Uint32Array` (each particle already carries whatever color it inherited at
spawn). TS's only job is a generic `u32 → '#rrggbb'` formatter — a format adapter, not game
knowledge. Bullet, spike, and player colors were already literal constants hardcoded directly in
`vortex.html`'s render calls, never part of game state (e.g. `drawGlowLine(..., '#ffffff', 3)`
for bullets) — those stay as TS rendering constants exactly as in the original; there's nothing
to eliminate there since they were never duplicated game-design facts to begin with.

**Fixed-timestep accumulator lives in TS**, inside `GameCanvas.tsx`'s existing RAF loop —
consistent with `AGENTS.md`'s own rule that the loop lives in a single `useEffect`. Each real
frame: compute real `dt` (clamped), accumulate it, then call `world.tick()` (no `dt` param —
Rust bakes in `const FIXED_DT: f32 = 1.0/60.0`) in a `while (accumulator >= FIXED_DT)` loop,
capped at a small max step count per frame (e.g. 5) to avoid a spiral-of-death after
backgrounding/tab-switch. Input is sampled once per real frame via `world.set_input(...)` before
that loop, not per fixed step.

**New toolchain requirement**: `wasm-pack` (`cargo install wasm-pack`) — `wasm32-unknown-unknown`
rustup target is already installed. Vite integration via `vite-plugin-wasm` +
`vite-plugin-top-level-await`, consuming `wasm-pack build --target bundler` output.

### Migration scope

- **Delete** (superseded by `engine/`): `src/engine/tube.ts`, `entities.ts`, `game.ts`,
  `__tests__/update.spec.ts`.
- **Rewrite**: `src/engine/render.ts` (read WASM typed arrays instead of a TS `GameState`
  object), `src/components/GameCanvas.tsx` (load/init the WASM module, run the fixed-timestep
  accumulator, call `world.set_input()`/`tick()` instead of the old TS `update()`).
- **Minor adjustment only**: `Hud.tsx`, `StartScreen.tsx`, `GameOverOverlay.tsx`, `App.tsx` —
  these already only consume primitive score/level/zaps/lives numbers and a state string; only
  the import source for the state-name type/constants changes.
- **Phase 0 stands as committed** — no rework; the scaffold, Android init, and Tauri shell are
  unaffected by where the game engine lives.
- New commits, not history rewriting — Phases 1–2's existing commits stay in the log; the
  rework lands as new commits that replace their file contents.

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
   - `cargo test` (run from `engine/`) — must be 100% green (from the revised Phase 1 onward);
     this is the primary regression gate for engine logic, replacing the original plan's
     `npx vitest run`.
   - `npx tsc --noEmit` — gates the TS/React layer.
   - The phase-specific manual verification steps listed in that phase's checkpoint below.
   - Re-run the IP-hygiene grep gate:
     `grep -riE 'tempest|superzapper|\bclaw\b' --include=*.{ts,tsx,rs,json,md,html} .`
3. **Commit**: review staged content (`git status` / `git diff --staged`) before committing —
   stage only the intended files, never a blanket `git add -A` without checking. Commit message
   describes what the phase delivered. **No Claude/Anthropic co-author trailer** on any commit
   in this repo (standing instruction).
4. **Push** to `origin` (`ChipCreates/arctron`).
5. **Stop.** Ask via AskUserQuestion whether to continue to the next phase or pause here. Do
   not start the next phase's work until the user answers.

---

## Phase 0 — Bootstrap & scaffold — ✅ DONE (`317cd8f`)

Scaffolded Tauri + React + TS + Vite, Android init with `fullSensor` orientation, verified
placeholder screen on Linux/Android/Web. No rework needed by the Rust/WASM revision above.

---

## Phase 1 — Port the engine to Rust/WASM

### Step 1.0 — Toolchain & crate scaffold
- `cargo install wasm-pack`.
- New root `Cargo.toml` workspace with `members = ["src-tauri", "engine"]`; verify `src-tauri`
  still builds/bundles correctly once nested under a workspace (well-supported Tauri pattern,
  but confirm rather than assume).
- `engine/Cargo.toml`: `crate-type = ["cdylib", "rlib"]`, `wasm-bindgen` dependency.
- `npm install -D vite-plugin-wasm vite-plugin-top-level-await`; wire into `vite.config.ts`.
- Add an npm `build:wasm` script (`wasm-pack build engine --target bundler --out-dir
  ../src/engine-wasm`); prepend it to the existing `dev`/`build` npm scripts so Tauri's already-
  configured `beforeDevCommand`/`beforeBuildCommand` (`npm run dev` / `npm run build`)
  automatically rebuild the WASM crate too, with no `tauri.conf.json` changes needed.

### Step 1.1 — `tube.rs` (plain Rust)
Port `ShapeKind` enum, `shape_mul()`, `shape_extent()` (with cache), `available_play_area()`,
and the `Tube` struct (`layout()`, `corner()`, `lane_mid()`, `wrap()`) from the removed
`src/engine/tube.ts` (originally vortex.html:373–468), preserving the anisotropic
`r_near_x/y`/`r_far_x/y` split and `maxStretch = 1.55` clamp exactly.

### Step 1.2 — `entities.rs` (plain Rust)
Port `EnemyType` (Talon/Bulwark/Lancer — no `chevron`), `EnemyState`, `Player`/`Enemy`/
`Bullet`/`Spike`/`Particle`/`Star` structs, `GameState`, `new_game()`, `init_stars()`,
`setup_level()`, `spawn_enemy()` from the removed `src/engine/entities.ts`.

### Step 1.3 — `game.rs` (plain Rust)
Port the state machine and `tick()` (fixed-dt version of `update(dt)`) from the removed
`src/engine/game.ts`/`vortex.html`, including `try_fire`/`do_zap`/`kill_player`/`spawn_burst`
and the `respawn_timer` field (still needed under fixed timestep — replaces the original's
`setTimeout`). All 7 preserved behaviors from the original brief carry over unchanged:
anisotropic tube sizing, continuous `fLane`, bullet-vs-enemy before bullet-vs-spike, Lancer
plants/Bulwark splits without credit, Zap clearing behavior, the two-phase transition timing,
and the three enemy behaviors. Add the `ColorKind` enum here, replacing string color fields.

### Step 1.4 — `lib.rs`: the `World` wasm-bindgen facade
`#[wasm_bindgen] struct World` wrapping `GameState`. Exported: `new()`, `tick()`,
`set_input(dir, firing, zap_queued)`, `start_game(w, h, is_touch)`; scalar getters (score,
level, lives, zaps, state, transition timers, `cx`/`cy` for the transition's `scaleMul`
post-scale); and screen-space typed-array getters, computed fresh from the current `GameState`
on every call (never cached, per `AGENTS.md`'s detachment warning):
- Wireframe: `tube_ring_near/mid1/mid2/far_xs/ys()` for the active tube, plus the same set
  prefixed `old_tube_`/`next_tube_` (valid only during `TRANS`).
- Entities: `enemy_xs/ys/sizes/types()`, `bullet_x1s/y1s/x2s/y2s()` (trail line endpoints),
  `spike_x1s/y1s/x2s/y2s()` + `spike_active()` (sized `tube.n`), `particle_xs/ys/ages/lifes()`,
  `star_xs/ys/rs/as()`, `player_ax/ay/bx/by/outx/outy()` + `player_visible()` (pre-resolved
  invuln-flicker check).
- Color: `enemy_colors()`, `particle_colors()` — packed `0xRRGGBB` `Uint32Array`s.

### Step 1.5 — Rust unit tests (`cargo test`, replaces the vitest suite for engine logic)
Port the 5 existing tests and their `makeState()`-equivalent fixture as `#[test]` functions in
`game.rs`/`tube.rs`, operating on plain `GameState` — no wasm-bindgen involved, so they run
natively and fast: bullet-vs-enemy-before-spike, Lancer-plants-not-dies, Bulwark-splits-without-
credit, anisotropic tube sizing, `fLane` continuity.

### Step 1.6 — Remove superseded TypeScript
Delete `src/engine/tube.ts`, `entities.ts`, `game.ts`, `__tests__/update.spec.ts`. This leaves
`src/engine/render.ts` and `src/components/GameCanvas.tsx` with dangling imports — expected and
intentional, not a bug: they're both listed as full rewrites in Phase 2 (Migration scope,
above), which is where the new WASM-based `render.ts`/`GameCanvas.tsx` land and the app builds
end-to-end again. Leave `vitest`/`vite-plugin-pwa` installed for any future TS/React-level
tests — just nothing currently exercises them until Phase 2's rewrite lands.

### Checkpoint 1
Standard checkpoint procedure, **with one deliberate exception to the general "test the phase"
gate**: `cargo test` (run from `engine/`) and `npm run build:wasm` are the actual gates for this
phase, both must be green. `npx tsc --noEmit` and `npx vite build` are **expected to fail**
after Step 1.6 — `render.ts`/`GameCanvas.tsx` won't compile again until Phase 2 rewires them to
the new engine. Confirm the failure is exactly that (missing imports from the deleted files)
and nothing else, so a real regression doesn't hide behind the expected one. No renderer is
wired yet, so no manual/visual check applies here. IP-hygiene grep gate as usual.

---

## Phase 2 — Canvas + render loop (WASM-driven)

### Step 2.1 — WASM loader & fixed-timestep accumulator
`src/engine/wasm.ts`: async init wrapper around the `wasm-pack --target bundler` output.
`GameCanvas.tsx`: replace the old TS `update()` call with the accumulator loop described above,
calling `world.tick()` 0–5 times per real frame.

### Step 2.2 — `render.ts` rewrite
No projection trig in TS at all — iterate the screen-space typed-array getters (re-fetched
every frame, never cached) and issue the same `ctx.lineTo`/`ctx.fillRect`/glow-line calls as
before, just reading pre-computed points instead of calling `tube.laneMid()`/`corner()` locally.
The transition's echo/shrink-in scaling (`scaledCorner`'s `x' = cx + (x-cx)*scaleMul`) is the
one bit of position math that stays in TS, applied to the wireframe points after reading them.
New `colors.ts`: a single generic `toHex(u32): string` formatter — no per-color lookup table.

### Step 2.3 — Re-wire `GameCanvas.tsx`
Same external shape as before (temporary inline keyboard handler slated for replacement in
Phase 3, throttled HUD/state callbacks) but driving `World` via `set_input()`/`tick()` instead
of the old TS `update()`.

### Step 2.4/2.5 — HUD & overlays
`Hud.tsx`, `StartScreen.tsx`, `GameOverOverlay.tsx`, `App.tsx`: only the import source for the
game-state-name type/constants changes (now from `src/engine/wasm.ts`, mapping Rust's `u8`
state enum to the same `'start'|'play'|'trans'|'over'` strings) — everything else is unchanged
since these components only ever consumed primitive values.

### Checkpoint 2
Same manual verification bar as originally planned — visually confirm tube/player/enemy
rendering, keyboard movement, and the full two-phase transition animation via the web build
(headless Chrome + CDP click/keyboard driving, as used for the original Checkpoint 2). `cargo
test` still green. Confirm Linux and Android builds still compile with the new WASM step wired
into `npm run build`/`npm run tauri android build`.

---

## Phase 3 — Input layer

### Step 3.1 — `src/platform/input.ts` interface
- Task 3.1.1: Define an interface the engine consumes (e.g. `{ dir: -1|0|1, fLaneDelta: number,
  firing: boolean, zapQueued: boolean }` sampled once per frame).

### Step 3.2 — Keyboard source
- Task 3.2.1: Port arrow/A-D/space/shift handling (vortex.html:535–543, 770–779), replacing
  Phase 2's temporary inline handler.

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
- Task 3.6.1: All sources feed one merged input snapshot per frame into
  `world.set_input(...)`, called once per real frame before the fixed-step tick loop (not into
  a TS `update(dt)` — the engine now lives in Rust/WASM per the Phase 1/2 revision above).

### Checkpoint 3 — done

Implemented as planned, with one engine-side addition: `EngineInput` gained an `f_lane_delta:
f32` field (`engine/src/entities.rs`), applied once in `tick()` then cleared — mirroring the
original's `rotateByPixels`, which moved `fLane` instantly on each touchmove rather than
scaling by `dt` like keyboard movement. `World::set_input` took the new parameter
(`dir, f_lane_delta, firing, zap_queued`). `src/platform/input.ts`'s `InputManager` owns
keyboard listeners (`attach(onActivate)`) and merges keyboard + touch/mouse (fed by
`TouchControls.tsx` via `addPadDeltaPixels`/`setTouchFiring`/`queueTouchZap`) + gamepad
(polled once per frame in `sample()`) into one `InputSnapshot`. `GameCanvas.tsx` calls
`inputManager.sample()` once per real frame and keeps only the "activate on Space/Control/
Enter" logic locally (it needs `World`/viewport access `InputManager` doesn't have).
`TouchControls.tsx` is a verbatim port of the swipe pad + fire/zap buttons
(vortex.html:552–624); its CSS moved into `App.css`. Two deliberate, documented deviations
from the original, both judgment calls made without re-asking since they fix apparent bugs
in the spec rather than changing intended behavior: (1) firing is sampled fresh from
`keys[' '] || keys['Control']` each frame instead of via the original's separate `firePressed`
latch variable, which avoids a bug where pressing Control and releasing it left `firePressed`
stuck `true` forever (keyup only cleared it for Space); (2) the swipe pad's own
state-START/OVER "tap to start" branch (`padStart`'s `handleFireOrStart` call, and
`btnFire`'s bindHold-triggered one) was not ported, since `#touch` sits at z-index 8 under
`#overlay`'s z-index 10 in the original CSS — those branches are unreachable there, and our
React `StartScreen`/`GameOverOverlay` overlays (full-viewport, on top) already cover
activation via tap/click.

Verified: `cargo test` (5/5) and `cargo clippy` clean; `npx tsc --noEmit` and `npx vite build`
clean. Manual: headless-Chrome CDP driving of the web build confirmed keyboard-hold,
mouse-drag-on-pad, and real dispatched touch events on the pad all move the player
(`player_ax/ay` deltas), the fire button spawns a bullet, the zap button and Shift key both
consume a zap charge — via a temporary `window.__arctronWorld` DEV-only hook, reverted before
commit. No physical gamepad was available on this machine, so gamepad input was verified by
code review only (matches the same `InputSnapshot` shape as keyboard/touch) — noted as
skipped per the checkpoint's own allowance. Linux: native Tauri debug build compiles and
launches without crashing. Android: debug APK built, installed, and run on the `qm_test`
emulator; touch controls render in the correct portrait layout; tap-to-start and a real
`adb shell input touchscreen swipe` both work end-to-end, confirmed visually (player wedge
moved from its spawn lane to a different rim position after the swipe). The `__arctronWorld`
DEV-only hook isn't present in this release-mode Android build, so numeric confirmation on
Android specifically wasn't available (attempted via WebView remote debugging over
`adb forward` to the `webview_devtools_remote_*` socket; hook absent as expected) — the
touch-handling code itself is the identical shared bundle already verified numerically on
the web build, so this is judged sufficient rather than worth a debug Android build just for
the hook. IP-hygiene grep clean.

---

## Phase 4 — Platform abstraction (`/src/platform`)

### Step 4.1 — Storage
- Task 4.1.1: `npm run tauri add store` (installs `@tauri-apps/plugin-store` +
  `tauri-plugin-store` crate, registers it in `Cargo.toml`/`lib.rs`).
- Task 4.1.2: `storage.ts` interface (`get`/`set`), `storage.tauri.ts`
  (`@tauri-apps/plugin-store`, lazy-memoized `load('store.json')`), `storage.web.ts` using
  **IndexedDB** (not `localStorage` — per the AGENTS.md-driven decision above; the Web/PWA
  target has no Tauri backend to route saves through, and IndexedDB was chosen over
  `localStorage` for that fallback this session).
- Task 4.1.3: Save payload includes a `version` field (e.g. `{ version: 1, highScore,
  settings }`) per `AGENTS.md`'s save-versioning rule; forward-compatible load logic to be
  finalized once the full payload shape lands in Phase 5.

### Step 4.2 — Haptics
- Task 4.2.1: `npm run tauri add haptics` (installs `@tauri-apps/plugin-haptics` +
  `tauri-plugin-haptics` crate).
- Task 4.2.2: `haptics.ts` interface, `haptics.web.ts` (`navigator.vibrate()`, PWA fallback
  only), `haptics.tauri.ts` (plugin's vibrate/impact calls).

### Step 4.3 — Audio
- Task 4.3.1: Port the synthesized-SFX WebAudio module unchanged (vortex.html:344–366) —
  single implementation, no `.tauri.ts`/`.web.ts` split needed (works identically in both).
  Triggered by draining `World`'s per-tick event queue (fire/hit/spawn/death/zap/level) each
  frame, mirroring the old TS engine's `events` array design.

### Step 4.4 — Selection point
- Task 4.4.1: `src/platform/index.ts` — `isTauri()` from `@tauri-apps/api/core` selects
  `tauriStorage`/`webStorage` and `tauriHaptics`/`webHaptics`; every consumer imports only from
  this file, never reaching into `.tauri.ts`/`.web.ts` directly.

### Step 4.5 — Capabilities
- Task 4.5.1: Add `src-tauri/capabilities/*.json` entries for `store:default` and
  `haptics:default`, scoping haptics to `"platforms": ["android"]`.

### Checkpoint 4 — done

`npm run tauri add store`/`add haptics` did most of Step 4.5's capability work automatically:
`store:default` landed in `capabilities/default.json`, and the CLI created a new
`capabilities/mobile.json` scoping `haptics:default` to `["android", "iOS"]` on its own
(tighter than the plan's own suggestion, and consistent with haptics having no desktop
backend). One fix was needed on top of the CLI's own `src-tauri/src/lib.rs` edit: it
unconditionally called `.plugin(tauri_plugin_haptics::init())`, but `Cargo.toml` scopes the
`tauri-plugin-haptics` *dependency itself* to `cfg(any(target_os = "android", target_os =
"ios"))` — so desktop (`cargo check`) failed with an unresolved-crate error. Fixed by gating
that one `.plugin(...)` call behind the matching `#[cfg(...)]` on a `let builder = ...`
rebinding, verified with a fresh `cargo check`.

`src/platform/storage.ts` defines the versioned save shape (`SaveDataV1 { version: 1,
highScore: number }`) and a generic `PlatformStorage` interface; `storage.tauri.ts` lazily
loads a `tauri-plugin-store` `store.json` (autoSave), `storage.web.ts` is a small IndexedDB
wrapper. Per the plan's own phasing, this ships the plumbing only — the first real caller
(persistent high score, read on boot / written on game over) is Phase 5's Step 5.1, not this
phase's job. `src/platform/haptics.ts` + `.tauri.ts` (`impactFeedback`) + `.web.ts`
(`navigator.vibrate`) are a matching split. `src/platform/index.ts` is the `isTauri()`
selection point for both. `src/platform/audio.ts` is a verbatim port of vortex.html's
synthesized SFX (`ensureAudio`/`beep`/`sfx`), plus a new `drainEvents(codes, haptics)` that
maps `World::take_events()`'s byte codes (matching `EngineEvent`'s discriminant order exactly)
to both a beep and, for hit/zap/death, a haptic impact — haptics reuses this same drain rather
than polling separately, since the drain loop exists for audio's sake regardless.
`GameCanvas.tsx` calls `w.take_events()` once per real frame (after the tick loop, before
render) and drains it. `ensureAudio()` is called from every user-gesture entry point that
existed before (keyboard keydown, touch-pad start, fire/zap button down, and the
StartScreen/GameOverOverlay tap-to-start/retry), matching the original's `ensureAudio()`
call sites.

Verified: `cargo test` (5/5, engine unchanged this phase) and `cargo clippy` clean for both
`engine/` and `src-tauri/`; `npx tsc --noEmit` and `npx vite build` clean. Manual, via a
temporary DEV-only `window.__arctronPlatform` hook (reverted before commit): on the web build,
`storage.set`/`.get` round-tripped through IndexedDB correctly (including returning `null` for
a missing key), firing spawned oscillators (audio), and a zap press recorded exactly one
`haptics.impact('medium')` call. Linux: native Tauri debug build compiles, launches, and exits
cleanly with the store plugin registered (no `store.json` yet — nothing calls `storage.set`
until Phase 5). Android: debug APK (with the mobile-only haptics plugin compiled in) builds
and installs cleanly, launches with no FATAL/panic in logcat. Confirming the on-screen ZAP
button actually reaches the engine took a few failed attempts before landing correctly: the
first several `adb shell input tap` sequences kept hitting the *game-over* overlay instead of
the button, because the player (no defensive input from the test script) reliably dies within
about a second and the overlay swallows taps at any coordinate once it's up — resolved by
cross-checking exact button coordinates via WebView remote debugging
(`adb forward` to `webview_devtools_remote_*`, `getBoundingClientRect()`) and tightening the
timing between the start-tap and the zap-tap. Once correctly targeted, the tap visibly
decremented the ZAP counter (2 → 1) — confirming touch → `queueTouchZap()` →
`world.set_input` → engine all wired correctly on-device. The actual vibration-motor trigger
on Android specifically wasn't independently confirmed (no distinctive logcat line, no
physical device available) — judged sufficient given the identical call site is verified
precisely on the shared web bundle and the plugin registers/invokes without error. IP-hygiene
grep clean.

One unrelated finding surfaced during this phase's `git status`: an untracked
`public/sounds/music/background-music.mp3` (a real ~3.6MB MP3, not generated by anything in
this phase's `npm run tauri add store`/`add haptics` — those touched only `package.json`,
`Cargo.toml`/`.lock`, `capabilities/`, `gen/schemas/`, and `src-tauri/src/lib.rs`, all reviewed
above). Left untouched and out of this commit; flagged to the user rather than deleted or
silently included, since its origin is unexplained.

---

## Phase 5 — Polish

### Step 5.1 — Persistent high score
- Task 5.1.1: On game over, compare/write `highScore` via `platform/storage`, using the
  versioned save payload shape from Phase 4 Task 4.1.3.

### Step 5.2 — Mute/volume toggle
- Task 5.2.1: Settings-backed mute flag gating `sfx`/music output; UI toggle on HUD or overlay.

### Step 5.3 — Pause
- Task 5.3.1: Manual pause button/key.
- Task 5.3.2: Replace the prototype's incomplete `PAUSED_BY_VIS` stub (vortex.html:639–641)
  with real pause-on-visibility/focus-loss and resume handling (pausing the fixed-timestep
  accumulator, not just skipping `tick()` calls, so no catch-up burst happens on resume).

### Step 5.4 — Hit-stop
- Task 5.4.1: ~40ms frame freeze + small flash on enemy kills.

### Step 5.5 — Haptics wiring
- Task 5.5.1: Trigger `platform/haptics` on hits and death.

### Step 5.6 — Title screen score display
- Task 5.6.1: Show last score + best score on the start overlay.

### Checkpoint 5 — done

All 6 steps landed. `platform/storage.ts` now defines `SaveDataV1 { version, highScore,
muted }` with `normalizeSaveData()` merging a loaded (possibly partial/older) payload over
defaults — the forward-compatible load logic deferred from Phase 4. `App.tsx` loads it once on
mount, writes a new high score on the PLAY→OVER transition (keyed on `gameState` alone, not
`hud.score`, so it fires once per game-over rather than on every HUD update while the overlay
is up), and `StartScreen.tsx` shows `LAST {lastScore} · BEST {bestScore}` (hidden until a
score exists, so a fresh install doesn't show "BEST 0"). Mute is a HUD button
(`Hud.tsx`/`#hud-controls`, positioned below the score row so it doesn't disturb `#hud`'s
`space-between` layout) backed by `audio.ts`'s `setMuted()`, which gates `beep()` and zeroes
the music gain node — haptics is a separate channel, intentionally unaffected. Pause is
`Escape`/`p` (`InputManager.attach`'s third callback) or the HUD PAUSE/RESUME button
(`GameCanvas`'s `togglePause()` imperative-handle method); `document.visibilitychange` and
`window.blur` both auto-pause (no auto-resume — matches the plan's replacement for the
original's broken `PAUSED_BY_VIS` stub, a genuine bug there:
`game.state = STATE.PAUSED_BY_VIS = true` assigns `true` to `game.state`, not a real pause
state, due to chained-assignment precedence). Resuming discards the accumulator and resets
`last = performance.now()`, so paused wall-clock time never turns into a catch-up tick burst.
Hit-stop reuses the original's dormant `flash_t` field (never set in vortex.html — see the
existing comment in `entities.rs`), now set to `HIT_FLASH_DUR = 0.08s` on every `Hit` event;
`GameCanvas.tsx` freezes the accumulator for `HIT_STOP_MS = 40ms` (shorter than the flash
duration on purpose, so the flash stays fully visible through the whole freeze and only starts
fading once ticking resumes) using the exact same skip-accumulating mechanism as manual pause.
Haptics-on-hit was already wired in Phase 4's `drainEvents()` (hit/zap/death → light/medium/
heavy) — Step 5.5 was a no-op confirmation, not new code.

Mid-checkpoint, hands-on play on the Linux build surfaced three issues fixed in this same
commit, all outside the original 6 steps:
- **Background music silently failed to play on the Linux (WebKitGTK) build**, despite working
  on the web/Android builds — SFX (WebAudio oscillators) worked fine, only the `<audio
  src="...">` element failed silently. Root cause judged to be WebKitGTK's stricter handling of
  the range/streaming requests a media element issues against Tauri's bundled-asset protocol,
  vs. a plain `fetch()` (which every other asset, including JS/wasm, already used
  successfully). Fixed by rewriting music playback in `audio.ts` to `fetch()` +
  `AudioContext.decodeAudioData()` + an `AudioBufferSourceNode`/`GainNode` — the same pathway
  already proven to work for SFX everywhere, sidestepping `<audio>`-element quirks entirely.
  Confirmed fixed on the Linux build by the user directly.
- **Enemy climb speed felt far too fast to react to** on actual hands-on play, despite matching
  `vortex.html`'s formula exactly (independently verified via a `performance.now()`-based
  timing harness against the live engine state: ~6.4s real time for an undefended player to
  take damage at level 1, consistent with the formula's ~4.85–6.5s theoretical range — so this
  was never a fixed-timestep/tick-rate bug, just the original's actual pacing). Per explicit
  user direction ("slow them way down" / "even slower"), added `ENEMY_SPEED_MUL = 0.2` in
  `entities.rs`'s `spawn_enemy()` — a deliberate, labeled deviation from the "preserve
  vortex.html exactly" brief, not a bug fix, tunable via that one constant.
- **The player marker visibly sat off-center from its lane after stopping to fire** — continuous
  `fLane` (preserved behavior #2) has no snap-to-lane by default, so the visual position and
  the integer `lane` used for firing/collision could differ by up to half a lane whenever
  keyboard/swipe movement stopped mid-lane. Per user direction ("movement needs to remain
  constant, just aligned on the lanes"), `game.rs`'s `tick()` now eases `f_lane` toward the
  nearest lane at `SNAP_RATE = 14` lanes/sec whenever there's no active movement input this
  tick — movement itself is unchanged while actively rotating; only the idle rest position is
  affected. New behavior, not in the original.

A process note on the debugging path to the music fix: diagnosing it required triggering a
real user gesture inside the native Tauri window without any X11 input-automation tooling
available (no `xdotool`/`ydotool`/`wmctrl` on this machine). Used a temporary `.setup()` hook
in `src-tauri/src/lib.rs` (`window.eval()` to auto-click the start overlay, later extended with
a temporary `debug_report` Tauri command + `withGlobalTauri: true` in `tauri.conf.json` to
report timing measurements back to the Rust process's stdout) — all reverted before this
commit, confirmed via `git diff` showing `lib.rs`/`tauri.conf.json` byte-identical to the prior
commit and a repo-wide grep for `__arctron`/`debug_report`/`withGlobalTauri` turning up nothing.
While that instrumentation was still in place mid-session, a `cargo build` invoked directly
(bypassing the `tauri build` CLI wrapper, used only to speed up the debug/rebuild loop) caused
the app to try loading `tauri.conf.json`'s dev-only `devUrl` (`http://localhost:1420`) instead
of the bundled frontend — a debug-profile default of the raw Cargo build, unrelated to the eval
hook itself — which is what the user saw as "crashing and not producing a display." Resolved by
rebuilding through `npm run tauri build -- --debug --no-bundle` (the same command used for
every other manual Linux verification in this project) rather than raw `cargo build` going
forward.

Verified: `cargo test` (5/5, all existing assertions unaffected by the difficulty/snap tuning
since the test fixtures construct enemies directly rather than through `spawn_enemy()`) and
`cargo clippy` clean for both `engine/` and `src-tauri/`; `npx tsc --noEmit` and `npx vite
build` clean. Manual, via headless-Chrome CDP against the web build (temporary DEV-only
`window.__arctronWorld` hook, reverted): storage round-trip (including a simulated app restart —
new page load, same IndexedDB — correctly showing a seeded `BEST 9999` on the start screen),
mute silencing oscillator creation and un-muting restoring it, pause via both `Escape` and the
HUD button (and resume via the HUD button), visibility-based auto-pause (via a simulated
`document.hidden` override + dispatched `visibilitychange`), and hit-stop/haptics firing on two
*organically-triggered* kills during a real sweep-fire sequence (score 0→250, exactly two
`'light'` haptic calls recorded — not forced via any debug hook). Linux: native Tauri debug
build compiles, launches, and was hands-on played by the user directly, who confirmed the audio
fix and both tuning changes. Android: not independently rebuilt this phase — no
Android-specific code changed (this phase is JS/TS plus one small, target-agnostic Rust engine
addition already covered by `cargo test`/`clippy`), relying on Phases 3–4's already-verified
native pipeline. IP-hygiene grep clean.

---

## Phase 6 — Platform packaging

### Step 6.1 — Android
- Task 6.1.1: App icon set, splash screen.

### Step 6.2 — Linux
- Task 6.2.1: Configure `tauri.conf.json` bundle targets for AppImage and/or `.deb`; build and
  smoke-test the artifact.

### Step 6.3 — Web
- Task 6.3.1: `vite-plugin-pwa` config (`display: 'fullscreen'`, `orientation: 'landscape'`,
  icons at 192/512/maskable); confirm installability in a browser. Confirm the WASM asset is
  correctly precached by the service worker.

### Step 6.4 — Windows (CI-only)
- Task 6.4.1: Add a `windows-latest` GitHub Actions job using `tauri-action` to produce
  NSIS/MSI bundles, including the `wasm-pack`/`build:wasm` step. This step's "test" is a green
  CI run, not local execution — Windows packaging is not achievable on this machine (see
  Context).

### Checkpoint 6 — done

A branded icon (1024×1024 PNG, generated programmatically — a cyan decagon tube wireframe with
two magenta "enemy" diamonds, matching the in-game aesthetic without referencing any
prohibited terms) replaced the default Tauri scaffold icon everywhere via `tauri icon`
(desktop/`icons/`, iOS, and Android `mipmap-*` all regenerated from one source). First pass had
the artwork extending to ~70% of the canvas radius, which got clipped by Android's adaptive
icon safe-zone mask on the user's real device (adaptive icons only guarantee ~66% is visible,
masked by a shape that varies per launcher) — confirmed visually, then fixed by shrinking the
artwork to ~51% radius and regenerating; confirmed fixed on the same physical device.

Android splash: `drawable/splash_background.xml` (solid black + centered icon, standard
`windowBackground`-based splash, works down to the project's `minSdk 24` without pulling in the
AndroidX SplashScreen compat library) wired into both `values/themes.xml` and
`values-night/themes.xml`. Both files, like `AndroidManifest.xml`'s existing
`screenOrientation` note, carry a comment flagging them as manual edits a future
`rm -rf gen && tauri android init` would silently wipe.

Linux: `tauri.conf.json`'s existing `bundle.targets: "all"` already covered this — a plain
`npm run tauri build` produced all three Linux formats in one pass (`.deb`, `.rpm`, AppImage).
`.deb` contents inspected via `dpkg-deb --contents`/`--info` (binary, desktop entry, icons at
3 sizes, correct `libwebkit2gtk-4.1-0`/`libgtk-3-0` dependencies) rather than installed
system-wide. AppImage smoke-tested directly (`--appimage-extract-and-run`, runs cleanly).

Web/PWA: `vite-plugin-pwa` (already a dependency, unused until now) configured in
`vite.config.ts` — `display: 'fullscreen'`, `orientation: 'landscape'`, 192/512/maskable icons
(the same safe-zone-padded artwork, already valid as a maskable icon with no further changes
needed), and an explicit `workbox.globPatterns` including `wasm` (Workbox's default patterns
are JS/CSS/HTML-only and would silently skip it). Verified for real, not just by reading the
build log: served the production build via `vite preview`, drove headless Chrome to confirm an
active service-worker registration, then inspected the actual browser Cache Storage contents
(`caches.open()` + `cache.keys()`) and found `assets/engine_bg-*.wasm` genuinely precached
alongside the JS/CSS/HTML/icons/manifest (14 entries total) — confirms the asset is cached, not
just listed in `sw.js`'s source. Background music (3.6 MB) deliberately left out of
`globPatterns` — precaching it would more than 6x the install payload for an asset that
degrades gracefully to a normal network fetch when not cached, unlike the WASM engine the game
can't run without.

Windows: `.github/workflows/windows-build.yml`, a `windows-latest` job using
`dtolnay/rust-toolchain` (stable + `wasm32-unknown-unknown`), `taiki-e/install-action` for a
prebuilt `wasm-pack` (avoids a slow from-source `cargo install` in CI), then
`tauri-apps/tauri-action@v0` with `args: --bundles nsis,msi`. Deliberately **not** creating a
GitHub Release (no `tagName` passed to the action) — this is a build-verification workflow, not
a publish pipeline, so producing a public release automatically would be scope beyond what was
asked; bundles are attached as a workflow-run artifact via `actions/upload-artifact` instead,
inspectable without being published anywhere. Triggers on push to `main` and manual
`workflow_dispatch`.

Verified: `cargo test` (5/5) and `clippy` clean for `engine/` and `src-tauri/` (no Rust source
changed this phase — only icons, Android resource XML, and web/CI config); `tsc`/`vite build`
clean, including with the PWA plugin active. Linux native `--debug --no-bundle` build still
launches cleanly after all the icon/config churn. Android: real physical device (not just the
emulator) — icon, splash, and general gameplay all confirmed by the user directly, including
the icon-clipping fix. Web: PWA installability criteria (manifest + active service worker +
reachable icons) and WASM precache confirmed via headless-Chrome cache inspection, not just a
clean build log. Windows: pushed and watched for a green run — see the commit for the specific
run link. IP-hygiene grep clean (including `.xml`/`.yml` this time, on top of the usual
extensions).

---

## Phase 7 — Stretch (only after 0–6 solid)

### Step 7.1 — Procedural music bed
### Step 7.2 — Difficulty/content curve pass
### Step 7.3 — Privacy-respecting session analytics
### Step 7.4 — Full CI build matrix (extend the Phase 6 Windows job to Linux/Android/Web) — ✅ DONE (`facddbb`, `c0dac53`)

### Checkpoint 7
Standard checkpoint procedure, scoped to whichever stretch items were actually done in this
pass (they may be tackled independently rather than all at once — checkpoint each one
separately if so). Push, stop, ask.
