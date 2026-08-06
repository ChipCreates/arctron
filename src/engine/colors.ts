// Colors cross the WASM boundary as packed 0xRRGGBB values (see
// engine/src/entities.rs's ColorKind + engine/src/lib.rs's color getters).
// This is a generic format adapter, not a color lookup table — it has no
// knowledge of which color means what in the game.
export function toHex(rgb: number): string {
  return '#' + rgb.toString(16).padStart(6, '0');
}
