// Thin bridge to the compiled Rust engine. `World` is directly usable once
// imported — wasm-pack's `--target bundler` output relies on
// vite-plugin-wasm/vite-plugin-top-level-await to instantiate the .wasm
// module as part of loading this one, so (unlike `--target web`) no
// explicit async init() call is needed here.
export { World } from '../engine-wasm/engine';

export const STATE = {
  START: 'start',
  PLAY: 'play',
  TRANS: 'trans',
  OVER: 'over',
} as const;
export type GameStateName = (typeof STATE)[keyof typeof STATE];

// Mirrors the state_code() mapping in engine/src/lib.rs.
const STATE_BY_CODE: readonly GameStateName[] = [STATE.START, STATE.PLAY, STATE.TRANS, STATE.OVER];

export function stateName(code: number): GameStateName {
  return STATE_BY_CODE[code] ?? STATE.START;
}
