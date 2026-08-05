// A small, self-contained PRNG (xorshift64*) standing in for the prototype's
// `Math.random()`. Kept dependency-free and seeded externally (rather than
// pulling in `rand`/`getrandom`, which need target-specific wasm32 feature
// wiring) so the core simulation stays plain Rust and deterministic under
// `cargo test` — the wasm-bindgen `World` facade in lib.rs is the only place
// that sources a real per-session seed (e.g. from `Math.random()`/`Date.now()`
// on the JS side); tests just pass a fixed seed.

#[derive(Debug, Clone)]
pub struct Rng {
    state: u64,
}

impl Rng {
    pub fn new(seed: u64) -> Self {
        // xorshift64* requires a nonzero state.
        Rng {
            state: if seed == 0 { 0x9E3779B97F4A7C15 } else { seed },
        }
    }

    fn next_u64(&mut self) -> u64 {
        let mut x = self.state;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.state = x;
        x.wrapping_mul(0x2545F4914F6CDD1D)
    }

    /// A float in [0, 1), matching the range of JS's `Math.random()`.
    pub fn next_f32(&mut self) -> f32 {
        ((self.next_u64() >> 40) as f32) / (1u32 << 24) as f32
    }
}
