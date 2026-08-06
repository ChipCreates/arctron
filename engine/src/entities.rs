// Entity shapes and game-state construction. Ported from the TS engine's
// entities.ts (itself ported from vortex.html's newGame(), initStars(),
// setupLevel(), spawnEnemy()).
use crate::rng::Rng;
use crate::tube::{Shape, Tube, Viewport, SHAPES};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GameStateName {
    Start,
    Play,
    Trans,
    Over,
}

/// Talon/Bulwark/Lancer — the prototype's internal type string was
/// 'chevron' for what displays as "Talon"; the TS port already renamed it,
/// carried straight through here.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EnemyType {
    Talon,
    Bulwark,
    Lancer,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EnemyState {
    Climb,
    Rim,
    Planted,
}

/// Colors cross the wasm-bindgen boundary as packed 0xRRGGBB values (see
/// lib.rs), resolved from these at the point of use — TS never needs to
/// know which color a given `ColorKind` maps to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ColorKind {
    Cyan,    // player
    Magenta, // talon
    Green,   // bulwark
    Amber,   // lancer / spikes
    // Bullets are white, but that color is a TS-side rendering literal
    // (never part of game state, same as in the original prototype), so
    // this variant currently has no Rust construction site. Kept for the
    // enum's documented completeness — the full 5-color palette used
    // anywhere in the game — not dead in the sense of being unreachable.
    #[allow(dead_code)]
    White,
}

impl ColorKind {
    pub fn rgb(self) -> u32 {
        match self {
            ColorKind::Cyan => 0x4dfcff,
            ColorKind::Magenta => 0xff2fd6,
            ColorKind::Green => 0x59ff8f,
            ColorKind::Amber => 0xffb020,
            ColorKind::White => 0xffffff,
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Player {
    pub lane: u32,
    pub f_lane: f32,
    pub invuln: f32,
    pub dead: bool,
}

#[derive(Debug, Clone, Copy)]
pub struct Enemy {
    pub kind: EnemyType,
    pub lane: u32,
    pub z: f32,
    pub speed: f32,
    pub state: EnemyState,
    pub flip_timer: f32,
    pub color: ColorKind,
    pub dead: bool,
}

#[derive(Debug, Clone, Copy)]
pub struct Bullet {
    pub lane: u32,
    pub z: f32,
    pub speed: f32,
    pub dead: bool,
}

#[derive(Debug, Clone, Copy)]
pub struct Spike {
    pub tip_z: f32,
}

#[derive(Debug, Clone, Copy)]
pub struct Particle {
    pub x: f32,
    pub y: f32,
    pub vx: f32,
    pub vy: f32,
    pub life: f32,
    pub age: f32,
    pub color: ColorKind,
}

#[derive(Debug, Clone, Copy)]
pub struct Star {
    pub x: f32,
    pub y: f32,
    pub r: f32,
    pub a: f32,
}

/// Fired by `tick()` in place of the prototype's direct `sfx.*()` calls, so
/// the engine stays audio-free — the JS side drains this queue each frame
/// and plays the corresponding sound (Phase 4).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EngineEvent {
    Fire,
    Hit,
    Spawn,
    Death,
    Zap,
    Level,
}

/// Sampled once per real frame by the caller (`World::set_input`) from
/// whichever input sources are active (keyboard only until Phase 3; swipe/
/// mouse/gamepad feed the same shape starting then). The engine never reads
/// keyboard/pointer globals itself.
#[derive(Debug, Clone, Copy, Default)]
pub struct EngineInput {
    pub dir: i8, // -1, 0, or 1
    /// Raw lane-fraction delta from swipe/mouse drag since the last sample,
    /// applied once (not scaled by dt) then cleared — mirrors the original's
    /// `rotateByPixels`, which moved fLane instantly on each touchmove event
    /// rather than on a per-tick basis.
    pub f_lane_delta: f32,
    pub firing: bool,
    pub zap_queued: bool,
}

pub struct GameState {
    pub state: GameStateName,
    pub score: u32,
    pub lives: i32,
    pub level: u32,
    pub zaps: u32,
    pub tube: Option<Tube>,
    pub player: Player,
    pub bullets: Vec<Bullet>,
    pub enemies: Vec<Enemy>,
    pub spikes: Vec<Option<Spike>>,
    pub particles: Vec<Particle>,
    pub stars: Vec<Star>,
    pub spawn_timer: f32,
    pub spawn_interval: f32,
    pub kills_this_level: u32,
    pub kills_needed: u32,
    pub trans_timer: f32,
    pub trans_dur: f32,
    pub shake_t: f32,
    // Decayed every frame like the original (which never set it to a
    // nonzero value — dead code there). Set on an enemy kill (game.rs) to
    // drive Phase 5's hit-stop flash.
    pub flash_t: f32,
    pub zap_flash_t: f32,
    pub time: f32,
    // Not present as GameState fields in the prototype — there they were a
    // setTimeout closure (respawn) and a module-level closure variable
    // (fireAccum). Both become ticked/stored state here since the engine
    // has no setTimeout/module-globals of its own.
    pub respawn_timer: f32,
    pub fire_accum: f32,
    pub old_tube: Option<Tube>,
    pub next_tube: Option<Tube>,
    pub events: Vec<EngineEvent>,
    pub rng: Rng,
    pub input: EngineInput,
}

pub fn new_game(seed: u64) -> GameState {
    GameState {
        state: GameStateName::Start,
        score: 0,
        lives: 3,
        level: 1,
        zaps: 2,
        tube: None,
        player: Player {
            lane: 0,
            f_lane: 0.0,
            invuln: 0.0,
            dead: false,
        },
        bullets: Vec::new(),
        enemies: Vec::new(),
        spikes: Vec::new(),
        particles: Vec::new(),
        stars: Vec::new(),
        spawn_timer: 0.0,
        spawn_interval: 1.4,
        kills_this_level: 0,
        kills_needed: 14,
        trans_timer: 0.0,
        trans_dur: 1.9,
        shake_t: 0.0,
        flash_t: 0.0,
        zap_flash_t: 0.0,
        time: 0.0,
        respawn_timer: 0.0,
        fire_accum: 0.0,
        old_tube: None,
        next_tube: None,
        events: Vec::new(),
        rng: Rng::new(seed),
        input: EngineInput::default(),
    }
}

pub fn init_stars(g: &mut GameState, viewport: Viewport) {
    g.stars.clear();
    for _ in 0..80 {
        g.stars.push(Star {
            x: g.rng.next_f32() * viewport.w,
            y: g.rng.next_f32() * viewport.h,
            r: g.rng.next_f32() * 1.6 + 0.3,
            a: g.rng.next_f32() * 0.6 + 0.2,
        });
    }
}

pub fn setup_level(g: &mut GameState, viewport: Viewport, n: Option<u32>) {
    let shape = SHAPES[((g.level - 1) % SHAPES.len() as u32) as usize];
    let far_is_point = shape == Shape::Spike || g.level.is_multiple_of(4);
    let seg_count = n.unwrap_or(12 + (g.level % 5));
    let mut tube = Tube::new(seg_count, shape, far_is_point);
    tube.layout(viewport);
    g.tube = Some(tube);
    g.spikes = vec![None; seg_count as usize];
    g.enemies.clear();
    g.bullets.clear();
    g.player.lane = 0;
    g.player.f_lane = 0.0;
    g.player.invuln = 1.2;
    g.zaps = 2;
    g.kills_this_level = 0;
    g.kills_needed = 12 + g.level * 2;
    g.spawn_timer = 0.6;
    g.spawn_interval = (1.4 - g.level as f32 * 0.06).max(0.45);
}

// User-directed difficulty tuning: the original's climb speed (matched
// exactly below, pre-multiplier) felt far too fast to react to during
// actual play-testing, even though it's a faithful port of vortex.html's
// formula. This is a deliberate, explicit deviation from the "preserve
// vortex.html exactly" brief — not a bug fix — requested after hands-on
// testing on the Linux build. Tune this one constant to adjust further.
const ENEMY_SPEED_MUL: f32 = 0.2;

pub fn spawn_enemy(g: &mut GameState) {
    let n = match &g.tube {
        Some(tube) => tube.n,
        None => return,
    };
    let lane = (g.rng.next_f32() * n as f32) as u32;
    let roll = g.rng.next_f32();
    let kind = if roll < 0.18 {
        EnemyType::Bulwark
    } else if roll < 0.34 && g.level > 1 {
        EnemyType::Lancer
    } else {
        EnemyType::Talon
    };
    let speed = (0.16 + g.level as f32 * 0.012)
        * (if kind == EnemyType::Bulwark { 0.7 } else { 1.0 })
        * (0.9 + g.rng.next_f32() * 0.3)
        * ENEMY_SPEED_MUL;
    let color = match kind {
        EnemyType::Talon => ColorKind::Magenta,
        EnemyType::Bulwark => ColorKind::Green,
        EnemyType::Lancer => ColorKind::Amber,
    };
    g.enemies.push(Enemy {
        kind,
        lane,
        z: 1.0,
        speed,
        state: EnemyState::Climb,
        flip_timer: 0.35 + g.rng.next_f32() * 0.2,
        color,
        dead: false,
    });
    g.events.push(EngineEvent::Spawn);
}
