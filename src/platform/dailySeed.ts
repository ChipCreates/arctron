// Deterministic per-day seed for the Daily Challenge mode. Lives in JS, not
// Rust, per AGENTS.md's paradigm divide — the engine never reads the clock
// itself, it only consumes values passed in from the JS/React layer.

export function todayDateKey(date: Date = new Date()): string {
  // Local-timezone accessors, not toISOString() (UTC) — the "day" boundary
  // must match the player's actual local day.
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function dailySeed(date: Date = new Date()): number {
  const str = todayDateKey(date);
  let h = 0x811c9dc5; // FNV-1a 32-bit offset basis
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) + 1; // unsigned, +1 guarantees nonzero — avoids World::start_game's 0 sentinel
}
