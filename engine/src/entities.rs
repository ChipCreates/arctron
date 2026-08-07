// Entity shapes and game-state construction. Ported from the TS engine's
// entities.ts (itself ported from vortex.html's newGame(), initStars(),
// setupLevel(), spawnEnemy()).
use crate::rng::Rng;
use crate::tube::{shape_for_level, Shape, Tube, Viewport};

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
    Warden,
    // User-requested "lane walker": shifts sideways to a random adjacent
    // lane at intervals while climbing (game.rs's Climb-state handling),
    // rather than climbing a fixed lane like the others — harder to lead a
    // shot on. Joins the same rim-hunt behavior as Talon/Warden once it
    // reaches the rim; see game.rs's Climb->Rim transition match.
    Strider,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EnemyState {
    Climb,
    Rim,
    Planted,
}

/// Difficulty selected on the start screen. `Classic` reproduces the
/// original single-tier tuning exactly (see `tuning()`), so it's the safe
/// default and existing behavior is a strict subset of this enum's range.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Difficulty {
    Casual,
    #[default]
    Classic,
    Insane,
}

pub struct DifficultyTuning {
    pub speed_mul: f32,
    pub spawn_interval_base: f32,
    pub spawn_interval_level_mul: f32,
    pub spawn_interval_floor: f32,
    pub starting_lives: i32,
    pub zap_base: u32,
}

impl Difficulty {
    pub fn tuning(self) -> DifficultyTuning {
        match self {
            Difficulty::Casual => DifficultyTuning {
                speed_mul: 0.8,
                spawn_interval_base: 1.55,
                spawn_interval_level_mul: 0.05,
                spawn_interval_floor: 0.6,
                starting_lives: 4,
                zap_base: 3,
            },
            Difficulty::Classic => DifficultyTuning {
                speed_mul: 1.0,
                spawn_interval_base: 1.4,
                spawn_interval_level_mul: 0.06,
                spawn_interval_floor: 0.45,
                starting_lives: 3,
                zap_base: 2,
            },
            Difficulty::Insane => DifficultyTuning {
                speed_mul: 1.35,
                spawn_interval_base: 1.25,
                spawn_interval_level_mul: 0.07,
                spawn_interval_floor: 0.35,
                starting_lives: 2,
                zap_base: 1,
            },
        }
    }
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
    Violet,  // warden
    Crimson, // strider
    // Bullets are white, but that color is a TS-side rendering literal
    // (never part of game state, same as in the original prototype), so
    // this variant currently has no Rust construction site. Kept for the
    // enum's documented completeness — the full color palette used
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
            ColorKind::Violet => 0xb26bff,
            ColorKind::Crimson => 0xff4d4d,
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
    pub hp: i32,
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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PowerUpKind {
    DoubleFire,
    BonusZap,
    // Original to Arctron, not ported from Tempest — see game.rs's drop-
    // selection weights and kill_player/collection effects.
    Shield,
    ExtraLife,
    ScoreSurge,
}

/// A rare kill-drop, climbing the same z/lane/speed path an enemy does —
/// but a pickup left uncollected at the rim is simply lost, not planted or
/// hunting (no state machine needed).
#[derive(Debug, Clone, Copy)]
pub struct PowerUp {
    pub kind: PowerUpKind,
    pub lane: u32,
    pub z: f32,
    pub speed: f32,
    pub dead: bool,
}

/// Fired by `tick()` in place of the prototype's direct `sfx.*()` calls, so
/// the engine stays audio-free — the JS side drains this queue each frame
/// and plays the corresponding sound (Phase 4). New variants are appended
/// at the end only — `audio.ts`'s EVENT_NAMES is order-coupled to these
/// discriminants via `World::take_events()`'s `as u8` cast.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EngineEvent {
    Fire,
    Hit,
    Spawn,
    Death,
    Zap,
    Level,
    PowerUp,
    // Appended after PowerUp, not inserted earlier — audio.ts's EVENT_NAMES
    // array is order-coupled to this enum via World::take_events()'s `as u8`
    // cast, so new variants must always go last.
    ShieldSave,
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
    /// True for the whole time a touch/mouse drag on the jog-wheel is held
    /// down, not just on ticks where it produced a nonzero f_lane_delta —
    /// see game.rs's INPUT_GRACE_S comment for why a per-tick-only signal
    /// isn't enough to keep the snap-to-lane ease from fighting a real,
    /// still-in-progress drag during the natural pauses between move events
    /// (or between separate flick gestures) within one held-down session.
    pub pad_active: bool,
}

pub struct GameState {
    pub state: GameStateName,
    pub difficulty: Difficulty,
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
    // On-player pickup flourish (render.ts's drawPowerUpFlash) — kind is
    // meaningless while power_up_flash_t <= 0.0. 0 = DoubleFire, 1 =
    // BonusZap, matching lib.rs's power_up_type_code() mapping.
    pub power_up_flash_t: f32,
    pub power_up_flash_kind: u8,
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
    // Short grace window (see game.rs's INPUT_GRACE_S) that keeps the
    // snap-to-nearest-lane ease from kicking in immediately after real
    // movement input — needed because a single real-time frame can run
    // several fixed ticks back-to-back (the JS-side catch-up accumulator),
    // and f_lane_delta is consumed/zeroed after the first of those sees it,
    // so without this the later sub-ticks in that same frame would read
    // "no active input" and start undoing the movement they're still part
    // of. Also smooths over normal touchmove event gaps on touch input.
    pub input_grace: f32,
    // Kill-streak multiplier state — combo_kills resets to 0 either when
    // combo_timer runs out (no kill for COMBO_WINDOW seconds) or the player
    // takes real damage; see game.rs.
    pub combo_kills: u32,
    pub combo_timer: f32,
    // Combo-fed shield charge: energy (0.0..=1.0) builds from direct-bullet
    // kills while no charge is banked; at 1.0 it grants shield_charges = 1.
    // A banked charge absorbs the next hit instead of costing a life. Unlike
    // combo_kills, energy is NOT reset by combo_timer expiry — only by an
    // actual unabsorbed hit — since it's a defensive resource, not an
    // offensive streak; see game.rs's kill_player.
    pub energy: f32,
    pub shield_charges: u32,
    pub power_ups: Vec<PowerUp>,
    pub double_fire_t: f32,
    // Per-run counters read by the achievement tracker (src/platform/
    // achievements.ts) at game-over — the generic Hit/PowerUp events don't
    // carry enemy/pickup type, so these can't be reconstructed from the
    // event stream alone.
    pub wardens_killed_this_run: u32,
    pub power_ups_collected_this_run: u32,
}

pub fn new_game(seed: u64, difficulty: Difficulty) -> GameState {
    GameState {
        state: GameStateName::Start,
        difficulty,
        score: 0,
        lives: difficulty.tuning().starting_lives,
        level: 1,
        zaps: difficulty.tuning().zap_base,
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
        power_up_flash_t: 0.0,
        power_up_flash_kind: 0,
        time: 0.0,
        respawn_timer: 0.0,
        fire_accum: 0.0,
        old_tube: None,
        next_tube: None,
        events: Vec::new(),
        rng: Rng::new(seed),
        input: EngineInput::default(),
        input_grace: 0.0,
        combo_kills: 0,
        combo_timer: 0.0,
        energy: 0.0,
        shield_charges: 0,
        power_ups: Vec::new(),
        double_fire_t: 0.0,
        wardens_killed_this_run: 0,
        power_ups_collected_this_run: 0,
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
    let is_portrait = viewport.h >= viewport.w;
    let shape = shape_for_level(g.level, is_portrait);
    let far_is_point = shape == Shape::Spike || g.level.is_multiple_of(4);
    let seg_count = n.unwrap_or(12 + (g.level % 5));
    let mut tube = Tube::new(seg_count, shape, far_is_point);
    tube.layout(viewport);
    g.tube = Some(tube);
    g.spikes = vec![None; seg_count as usize];
    g.enemies.clear();
    g.bullets.clear();
    g.power_ups.clear();
    g.player.lane = 0;
    g.player.f_lane = 0.0;
    g.player.invuln = 1.2;
    let tuning = g.difficulty.tuning();
    g.zaps = tuning.zap_base;
    g.kills_this_level = 0;
    g.kills_needed = 12 + g.level * 2;
    g.spawn_timer = 0.6;
    g.spawn_interval = (tuning.spawn_interval_base - g.level as f32 * tuning.spawn_interval_level_mul)
        .max(tuning.spawn_interval_floor);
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
    // Strider (12% weight, level >= 2) and Warden (10% weight, level >= 3)
    // are carved from Talon's default share and only open up at their
    // respective level gates — enemy *composition* otherwise stays fixed
    // across the whole game.
    let kind = if roll < 0.18 {
        EnemyType::Bulwark
    } else if roll < 0.34 && g.level > 1 {
        EnemyType::Lancer
    } else if roll < 0.46 && g.level >= 2 {
        EnemyType::Strider
    } else if roll < 0.56 && g.level >= 3 {
        EnemyType::Warden
    } else {
        EnemyType::Talon
    };
    let speed = (0.16 + g.level as f32 * 0.012)
        * (match kind {
            EnemyType::Bulwark => 0.7,
            EnemyType::Warden => 0.55,
            EnemyType::Strider => 0.8,
            _ => 1.0,
        })
        * (0.9 + g.rng.next_f32() * 0.3)
        * ENEMY_SPEED_MUL
        * g.difficulty.tuning().speed_mul;
    let color = match kind {
        EnemyType::Talon => ColorKind::Magenta,
        EnemyType::Bulwark => ColorKind::Green,
        EnemyType::Lancer => ColorKind::Amber,
        EnemyType::Warden => ColorKind::Violet,
        EnemyType::Strider => ColorKind::Crimson,
    };
    let hp = if kind == EnemyType::Warden { 2 } else { 1 };
    g.enemies.push(Enemy {
        kind,
        lane,
        z: 1.0,
        speed,
        state: EnemyState::Climb,
        flip_timer: 0.35 + g.rng.next_f32() * 0.2,
        color,
        dead: false,
        hp,
    });
    g.events.push(EngineEvent::Spawn);
}
