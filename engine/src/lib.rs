// The wasm-bindgen boundary. This is the *only* file in the crate allowed
// to depend on wasm-bindgen — tube.rs/entities.rs/game.rs/rng.rs are plain,
// wasm-bindgen-free Rust, testable natively via `cargo test`.
//
// Every getter here returns owned `Vec<T>` (wasm-bindgen converts these to
// fresh JS TypedArrays automatically — Vec<f32> -> Float32Array, Vec<u32> ->
// Uint32Array, Vec<u8> -> Uint8Array). This is a copy, not a zero-copy
// aliased view into WASM memory, which is a deliberate choice: at our data
// volumes (a few hundred floats/frame at most) the copy cost is negligible,
// and it sidesteps AGENTS.md's "never cache a view — it can silently detach
// on WASM memory growth" danger entirely, rather than requiring the JS side
// to discipline itself into always re-fetching. There is nothing to detach.

mod entities;
mod game;
mod rng;
mod tube;

use entities::{ColorKind, Difficulty, EngineInput, EnemyType, GameState, GameStateName};
use tube::{Point, Tube, Viewport};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct World {
    state: GameState,
}

fn viewport(w: f32, h: f32, is_touch: bool) -> Viewport {
    Viewport { w, h, is_touch }
}

fn color_rgb(c: ColorKind) -> u32 {
    c.rgb()
}

fn enemy_type_code(t: EnemyType) -> u8 {
    match t {
        EnemyType::Talon => 0,
        EnemyType::Bulwark => 1,
        EnemyType::Lancer => 2,
        EnemyType::Warden => 3,
        EnemyType::Strider => 4,
    }
}

fn power_up_type_code(k: entities::PowerUpKind) -> u8 {
    match k {
        entities::PowerUpKind::DoubleFire => 0,
        entities::PowerUpKind::BonusZap => 1,
    }
}

/// Shared by `enemy_sizes()` and `power_up_sizes()` — both grow slightly as
/// they climb toward the rim (z: 1 = far/center, 0 = near/rim).
fn depth_size(z: f32) -> f32 {
    12.0 + (1.0 - z) * 10.0
}

fn difficulty_from_code(code: u8) -> Difficulty {
    match code {
        0 => Difficulty::Casual,
        2 => Difficulty::Insane,
        _ => Difficulty::Classic,
    }
}

fn difficulty_code(d: Difficulty) -> u8 {
    match d {
        Difficulty::Casual => 0,
        Difficulty::Classic => 1,
        Difficulty::Insane => 2,
    }
}

fn state_code(s: GameStateName) -> u8 {
    match s {
        GameStateName::Start => 0,
        GameStateName::Play => 1,
        GameStateName::Trans => 2,
        GameStateName::Over => 3,
    }
}

/// Every ring point for a tube, concatenated as [near..., mid1..., mid2...,
/// far...] (each `n+1` points, a closed polygon). JS slices this using the
/// tube's `n` (exposed separately) rather than Rust exposing 4 getters per
/// axis per tube — same points spokes are drawn from (spoke i = near[i] to
/// far[i]), so no separate spoke data is needed.
fn all_ring_points(tube: &Tube) -> (Vec<f32>, Vec<f32>) {
    let mut xs = Vec::with_capacity(4 * (tube.n as usize + 1));
    let mut ys = Vec::with_capacity(4 * (tube.n as usize + 1));
    for z in [0.0, 0.33, 0.66, 1.0] {
        for i in 0..=tube.n {
            let p = tube.corner(i as f32, z);
            xs.push(p.x);
            ys.push(p.y);
        }
    }
    (xs, ys)
}

/// The prototype (vortex.html's drawPlayer) pushes the tip out by a flat
/// 12px regardless of the lane's actual width at that angle — fine on a
/// Circle tube, but on Box/Diamond/Star/Spike (whose lane width varies with
/// angle) it makes the marker look disproportionate on narrow vs. wide
/// lanes. User-directed deviation from the reference spec: scale the tip
/// depth by the lane's base width (`len`, below) instead of a flat pixel
/// constant. 0.12 was picked to roughly match the original's look on a
/// typical Circle-tube lane width, then verified visually on-device.
const TIP_DEPTH_RATIO: f32 = 0.12;

/// Mirrors the prototype's `drawPlayer()` geometry: the two rim points
/// bounding the player's current lane-straddling position, plus the
/// outward-pushed third point of the triangle.
struct PlayerGeometry {
    ax: f32,
    ay: f32,
    bx: f32,
    by: f32,
    out_x: f32,
    out_y: f32,
    visible: bool,
}

fn player_geometry(tube: &Tube, player: &entities::Player) -> PlayerGeometry {
    let pos = player.f_lane;
    let a: Point = tube.corner(pos, 0.0);
    let b: Point = tube.corner(pos + 1.0, 0.0);
    let mx = (a.x + b.x) / 2.0;
    let my = (a.y + b.y) / 2.0;
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let len = dx.hypot(dy);
    let len = if len == 0.0 { 1.0 } else { len };
    let nx = -dy / len;
    let ny = dx / len;
    let tip_depth = len * TIP_DEPTH_RATIO;
    let out_x = mx + nx * tip_depth;
    let out_y = my + ny * tip_depth;
    let flicker = if player.invuln > 0.0 {
        (player.invuln * 30.0).sin() > 0.0
    } else {
        true
    };
    PlayerGeometry {
        ax: a.x,
        ay: a.y,
        bx: b.x,
        by: b.y,
        out_x,
        out_y,
        visible: !player.dead && flicker,
    }
}

#[wasm_bindgen]
impl World {
    #[wasm_bindgen(constructor)]
    pub fn new(seed: f64) -> World {
        World {
            state: entities::new_game(seed as u64, Difficulty::default()),
        }
    }

    /// Boot-time star field for the idle Start screen — mirrors the
    /// prototype's separate `game = newGame(); initStars(game);` before any
    /// input has happened. `start_game()` below reinitializes stars again
    /// itself for the actual run, same as the original's `startGame()` did.
    pub fn init_stars(&mut self, w: f32, h: f32, is_touch: bool) {
        entities::init_stars(&mut self.state, viewport(w, h, is_touch));
    }

    /// Abandons the run in progress and drops back to the idle Start-screen
    /// state — same shape as `new()` + `init_stars()`, just reusing the
    /// existing World rather than requiring the caller to construct a new
    /// one. Used by the pause menu's "quit to menu" action.
    pub fn quit_to_menu(&mut self, w: f32, h: f32, is_touch: bool) {
        let seed = self.state.rng.next_f32().to_bits() as u64;
        self.state = entities::new_game(seed, Difficulty::default());
        entities::init_stars(&mut self.state, viewport(w, h, is_touch));
    }

    // `seed` is a sentinel-based override: 0 means "no override, reseed live
    // from the running rng" (the original retry behavior — a retry-after-
    // game-over isn't deterministically identical to the run that just
    // ended); any value > 0 (e.g. the daily-challenge date hash, which is
    // constructed to always be >= 1) pins the run's RNG deterministically.
    pub fn start_game(&mut self, w: f32, h: f32, is_touch: bool, difficulty: u8, seed: f64) {
        let seed_u64 = if seed > 0.0 {
            seed as u64
        } else {
            self.state.rng.next_f32().to_bits() as u64
        };
        self.state = game::start_game(seed_u64, viewport(w, h, is_touch), difficulty_from_code(difficulty));
    }

    pub fn set_input(
        &mut self,
        dir: i8,
        f_lane_delta: f32,
        firing: bool,
        zap_queued: bool,
        pad_active: bool,
    ) {
        game::set_input(
            &mut self.state,
            EngineInput {
                dir,
                f_lane_delta,
                firing,
                zap_queued,
                pad_active,
            },
        );
    }

    pub fn tick(&mut self, w: f32, h: f32, is_touch: bool) {
        game::tick(&mut self.state, viewport(w, h, is_touch));
    }

    // ---- scalars ----

    pub fn state(&self) -> u8 {
        state_code(self.state.state)
    }
    pub fn score(&self) -> u32 {
        self.state.score
    }
    pub fn level(&self) -> u32 {
        self.state.level
    }
    pub fn lives(&self) -> i32 {
        self.state.lives
    }
    pub fn zaps(&self) -> u32 {
        self.state.zaps
    }
    pub fn difficulty(&self) -> u8 {
        difficulty_code(self.state.difficulty)
    }
    pub fn kills_this_level(&self) -> u32 {
        self.state.kills_this_level
    }
    pub fn kills_needed(&self) -> u32 {
        self.state.kills_needed
    }
    pub fn trans_timer(&self) -> f32 {
        self.state.trans_timer
    }
    pub fn trans_dur(&self) -> f32 {
        self.state.trans_dur
    }
    pub fn zap_flash_t(&self) -> f32 {
        self.state.zap_flash_t
    }
    pub fn shake_t(&self) -> f32 {
        self.state.shake_t
    }
    pub fn flash_t(&self) -> f32 {
        self.state.flash_t
    }
    /// Tube center, needed by the JS side to apply the transition's
    /// `scaleMul` echo/shrink-in post-scale to the ring points below —
    /// that's the one bit of position math that stays in TS (see lib.rs
    /// module comment / PLAN.md).
    pub fn cx(&self) -> f32 {
        self.state.tube.map(|t| t.cx).unwrap_or(0.0)
    }
    pub fn cy(&self) -> f32 {
        self.state.tube.map(|t| t.cy).unwrap_or(0.0)
    }

    // ---- events (drained once per real frame by the JS audio layer, Phase 4) ----

    pub fn take_events(&mut self) -> Vec<u8> {
        std::mem::take(&mut self.state.events)
            .into_iter()
            .map(|e| e as u8)
            .collect()
    }

    // ---- tube wireframe (active / old / next) ----

    pub fn tube_n(&self) -> u32 {
        self.state.tube.map(|t| t.n).unwrap_or(0)
    }
    pub fn tube_ring_xs(&self) -> Vec<f32> {
        self.state
            .tube
            .map(|t| all_ring_points(&t).0)
            .unwrap_or_default()
    }
    pub fn tube_ring_ys(&self) -> Vec<f32> {
        self.state
            .tube
            .map(|t| all_ring_points(&t).1)
            .unwrap_or_default()
    }

    pub fn old_tube_n(&self) -> u32 {
        self.state.old_tube.map(|t| t.n).unwrap_or(0)
    }
    pub fn old_tube_ring_xs(&self) -> Vec<f32> {
        self.state
            .old_tube
            .map(|t| all_ring_points(&t).0)
            .unwrap_or_default()
    }
    pub fn old_tube_ring_ys(&self) -> Vec<f32> {
        self.state
            .old_tube
            .map(|t| all_ring_points(&t).1)
            .unwrap_or_default()
    }

    pub fn next_tube_n(&self) -> u32 {
        self.state.next_tube.map(|t| t.n).unwrap_or(0)
    }
    pub fn next_tube_ring_xs(&self) -> Vec<f32> {
        self.state
            .next_tube
            .map(|t| all_ring_points(&t).0)
            .unwrap_or_default()
    }
    pub fn next_tube_ring_ys(&self) -> Vec<f32> {
        self.state
            .next_tube
            .map(|t| all_ring_points(&t).1)
            .unwrap_or_default()
    }

    // ---- player ----
    //
    // Only `next_tube_player_*` variants exist below, not `old_tube_player_*`
    // — `state.tube` is left unchanged (still aliasing `old_tube`) for the
    // entire transition, only reassigned once the transition ends, so the
    // plain `player_*` getters already reflect the old tube's geometry
    // throughout both transition phases. Phase 2 of the transition (the
    // shrink-in) is the one case that needs a *different* tube's projection
    // of the player.

    pub fn player_ax(&self) -> f32 {
        self.state
            .tube
            .map(|t| player_geometry(&t, &self.state.player).ax)
            .unwrap_or(0.0)
    }
    pub fn player_ay(&self) -> f32 {
        self.state
            .tube
            .map(|t| player_geometry(&t, &self.state.player).ay)
            .unwrap_or(0.0)
    }
    pub fn player_bx(&self) -> f32 {
        self.state
            .tube
            .map(|t| player_geometry(&t, &self.state.player).bx)
            .unwrap_or(0.0)
    }
    pub fn player_by(&self) -> f32 {
        self.state
            .tube
            .map(|t| player_geometry(&t, &self.state.player).by)
            .unwrap_or(0.0)
    }
    pub fn player_out_x(&self) -> f32 {
        self.state
            .tube
            .map(|t| player_geometry(&t, &self.state.player).out_x)
            .unwrap_or(0.0)
    }
    pub fn player_out_y(&self) -> f32 {
        self.state
            .tube
            .map(|t| player_geometry(&t, &self.state.player).out_y)
            .unwrap_or(0.0)
    }
    pub fn player_visible(&self) -> bool {
        self.state
            .tube
            .map(|t| player_geometry(&t, &self.state.player).visible)
            .unwrap_or(false)
    }
    // Temporary diagnostics for the jog-wheel responsiveness investigation
    // — not used by render.ts, only by GameCanvas.tsx's debug overlay.
    pub fn player_f_lane(&self) -> f32 {
        self.state.player.f_lane
    }
    pub fn player_lane(&self) -> u32 {
        self.state.player.lane
    }
    pub fn input_grace(&self) -> f32 {
        self.state.input_grace
    }

    // Player geometry projected against `next_tube` specifically, for the
    // transition's shrink-in phase — see the comment above `player_ax()`.
    pub fn next_tube_player_ax(&self) -> f32 {
        self.state
            .next_tube
            .map(|t| player_geometry(&t, &self.state.player).ax)
            .unwrap_or(0.0)
    }
    pub fn next_tube_player_ay(&self) -> f32 {
        self.state
            .next_tube
            .map(|t| player_geometry(&t, &self.state.player).ay)
            .unwrap_or(0.0)
    }
    pub fn next_tube_player_bx(&self) -> f32 {
        self.state
            .next_tube
            .map(|t| player_geometry(&t, &self.state.player).bx)
            .unwrap_or(0.0)
    }
    pub fn next_tube_player_by(&self) -> f32 {
        self.state
            .next_tube
            .map(|t| player_geometry(&t, &self.state.player).by)
            .unwrap_or(0.0)
    }
    pub fn next_tube_player_out_x(&self) -> f32 {
        self.state
            .next_tube
            .map(|t| player_geometry(&t, &self.state.player).out_x)
            .unwrap_or(0.0)
    }
    pub fn next_tube_player_out_y(&self) -> f32 {
        self.state
            .next_tube
            .map(|t| player_geometry(&t, &self.state.player).out_y)
            .unwrap_or(0.0)
    }

    // ---- enemies ----

    pub fn enemy_xs(&self) -> Vec<f32> {
        let Some(tube) = self.state.tube else {
            return Vec::new();
        };
        self.state
            .enemies
            .iter()
            .map(|e| tube.lane_mid(e.lane as f32, e.z).x)
            .collect()
    }
    pub fn enemy_ys(&self) -> Vec<f32> {
        let Some(tube) = self.state.tube else {
            return Vec::new();
        };
        self.state
            .enemies
            .iter()
            .map(|e| tube.lane_mid(e.lane as f32, e.z).y)
            .collect()
    }
    pub fn enemy_sizes(&self) -> Vec<f32> {
        self.state.enemies.iter().map(|e| depth_size(e.z)).collect()
    }
    pub fn enemy_types(&self) -> Vec<u8> {
        self.state
            .enemies
            .iter()
            .map(|e| enemy_type_code(e.kind))
            .collect()
    }
    pub fn enemy_colors(&self) -> Vec<u32> {
        self.state
            .enemies
            .iter()
            .map(|e| color_rgb(e.color))
            .collect()
    }
    /// Parallel to the getters above — used by the renderer to dim a
    /// damaged (hp < max) Warden without a separate sprite.
    pub fn enemy_hp(&self) -> Vec<u8> {
        self.state.enemies.iter().map(|e| e.hp.max(0) as u8).collect()
    }

    // ---- power-ups ----

    pub fn power_up_xs(&self) -> Vec<f32> {
        let Some(tube) = self.state.tube else {
            return Vec::new();
        };
        self.state
            .power_ups
            .iter()
            .map(|p| tube.lane_mid(p.lane as f32, p.z).x)
            .collect()
    }
    pub fn power_up_ys(&self) -> Vec<f32> {
        let Some(tube) = self.state.tube else {
            return Vec::new();
        };
        self.state
            .power_ups
            .iter()
            .map(|p| tube.lane_mid(p.lane as f32, p.z).y)
            .collect()
    }
    pub fn power_up_types(&self) -> Vec<u8> {
        self.state
            .power_ups
            .iter()
            .map(|p| power_up_type_code(p.kind))
            .collect()
    }
    pub fn power_up_sizes(&self) -> Vec<f32> {
        self.state.power_ups.iter().map(|p| depth_size(p.z)).collect()
    }
    pub fn double_fire_t(&self) -> f32 {
        self.state.double_fire_t
    }

    // ---- combo ----

    pub fn combo_kills(&self) -> u32 {
        self.state.combo_kills
    }
    pub fn combo_multiplier(&self) -> u32 {
        if self.state.combo_kills == 0 {
            1
        } else {
            (1 + (self.state.combo_kills - 1) / 3).min(5)
        }
    }

    // ---- combo-fed shield charge ----

    pub fn energy(&self) -> f32 {
        self.state.energy
    }
    pub fn shield_charges(&self) -> u32 {
        self.state.shield_charges
    }

    // ---- run counters (read by the achievement tracker at game-over) ----

    pub fn wardens_killed_this_run(&self) -> u32 {
        self.state.wardens_killed_this_run
    }
    pub fn power_ups_collected_this_run(&self) -> u32 {
        self.state.power_ups_collected_this_run
    }

    // ---- bullets (trail line endpoints) ----

    pub fn bullet_x1s(&self) -> Vec<f32> {
        let Some(tube) = self.state.tube else {
            return Vec::new();
        };
        self.state
            .bullets
            .iter()
            .map(|b| tube.lane_mid(b.lane as f32, (b.z - 0.03).max(0.0)).x)
            .collect()
    }
    pub fn bullet_y1s(&self) -> Vec<f32> {
        let Some(tube) = self.state.tube else {
            return Vec::new();
        };
        self.state
            .bullets
            .iter()
            .map(|b| tube.lane_mid(b.lane as f32, (b.z - 0.03).max(0.0)).y)
            .collect()
    }
    pub fn bullet_x2s(&self) -> Vec<f32> {
        let Some(tube) = self.state.tube else {
            return Vec::new();
        };
        self.state
            .bullets
            .iter()
            .map(|b| tube.lane_mid(b.lane as f32, b.z).x)
            .collect()
    }
    pub fn bullet_y2s(&self) -> Vec<f32> {
        let Some(tube) = self.state.tube else {
            return Vec::new();
        };
        self.state
            .bullets
            .iter()
            .map(|b| tube.lane_mid(b.lane as f32, b.z).y)
            .collect()
    }

    // ---- spikes (only active ones; no lane/index data needed to draw a line) ----

    pub fn spike_x1s(&self) -> Vec<f32> {
        self.spike_points().0
    }
    pub fn spike_y1s(&self) -> Vec<f32> {
        self.spike_points().1
    }
    pub fn spike_x2s(&self) -> Vec<f32> {
        self.spike_points().2
    }
    pub fn spike_y2s(&self) -> Vec<f32> {
        self.spike_points().3
    }

    // ---- particles ----

    pub fn particle_xs(&self) -> Vec<f32> {
        self.state.particles.iter().map(|p| p.x).collect()
    }
    pub fn particle_ys(&self) -> Vec<f32> {
        self.state.particles.iter().map(|p| p.y).collect()
    }
    pub fn particle_ages(&self) -> Vec<f32> {
        self.state.particles.iter().map(|p| p.age).collect()
    }
    pub fn particle_lifes(&self) -> Vec<f32> {
        self.state.particles.iter().map(|p| p.life).collect()
    }
    pub fn particle_colors(&self) -> Vec<u32> {
        self.state
            .particles
            .iter()
            .map(|p| color_rgb(p.color))
            .collect()
    }

    // ---- stars ----

    pub fn star_xs(&self) -> Vec<f32> {
        self.state.stars.iter().map(|s| s.x).collect()
    }
    pub fn star_ys(&self) -> Vec<f32> {
        self.state.stars.iter().map(|s| s.y).collect()
    }
    pub fn star_rs(&self) -> Vec<f32> {
        self.state.stars.iter().map(|s| s.r).collect()
    }
    pub fn star_as(&self) -> Vec<f32> {
        self.state.stars.iter().map(|s| s.a).collect()
    }
}

impl World {
    fn spike_points(&self) -> (Vec<f32>, Vec<f32>, Vec<f32>, Vec<f32>) {
        let Some(tube) = self.state.tube else {
            return (Vec::new(), Vec::new(), Vec::new(), Vec::new());
        };
        let mut x1s = Vec::new();
        let mut y1s = Vec::new();
        let mut x2s = Vec::new();
        let mut y2s = Vec::new();
        for (i, sp) in self.state.spikes.iter().enumerate() {
            if let Some(sp) = sp {
                let a = tube.lane_mid(i as f32, 1.0);
                let b = tube.lane_mid(i as f32, sp.tip_z);
                x1s.push(a.x);
                y1s.push(a.y);
                x2s.push(b.x);
                y2s.push(b.y);
            }
        }
        (x1s, y1s, x2s, y2s)
    }
}
