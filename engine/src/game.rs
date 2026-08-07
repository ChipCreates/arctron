// Game state machine and the per-tick simulation step. Ported from the TS
// engine's game.ts (itself ported from vortex.html's update(), tryFire(),
// doZap(), spawnBurst(), killPlayer()) — now stepped on a fixed timestep
// instead of a variable one (PLAN.md architecture revision).
//
// The 7 behaviors from the original brief that must be preserved exactly
// are called out inline at the point they're implemented, below.
use crate::entities::{
    setup_level, spawn_enemy, ColorKind, Difficulty, EngineInput, Enemy, EnemyState, EnemyType,
    EngineEvent, GameState, GameStateName, Particle, PowerUp, PowerUpKind,
};
use crate::tube::{shape_for_level, Point, Shape, Tube, Viewport};

/// Baked-in fixed simulation step. The accumulator that decides *how many*
/// times to call `tick()` per real frame lives on the JS side
/// (GameCanvas.tsx), per AGENTS.md's fixed-timestep rule.
pub const FIXED_DT: f32 = 1.0 / 60.0;

/// Phase 5 hit-stop: brief white flash on an enemy kill, timed to roughly
/// coincide with GameCanvas.tsx's ~40ms real-time freeze on the same event
/// (`flash_t` was ported from the original's dormant, never-set field —
/// see entities.rs).
const HIT_FLASH_DUR: f32 = 0.08;

/// Score awarded per unused zap when a level completes — leftover zaps
/// used to be silently discarded on every level reset, so there was no
/// cost to panic-zapping the instant things got hairy. Banking them turns
/// "zap now or hold" into an actual decision. ~10x a spike-hit's value
/// (5 pts): meaningful, but not a dominant scoring strategy on its own.
const ZAP_BANK_BONUS: u32 = 50;

/// Seconds since the last direct-bullet kill before the combo streak
/// resets. Long enough to chain across normal fire-rate gaps, short enough
/// that idling/turtling still costs the multiplier.
const COMBO_WINDOW: f32 = 2.5;
/// Kills per multiplier step (1x, 2x, 3x... capped at COMBO_MULT_CAP).
const COMBO_STEP: u32 = 3;
const COMBO_MULT_CAP: u32 = 5;

/// Chance a direct-bullet kill drops a power-up. Zap kills never roll this
/// — same reasoning as combo exclusion: an escape valve isn't a skill
/// expression that should be rewarded.
const POWERUP_DROP_CHANCE: f32 = 0.04;
const POWERUP_SPEED: f32 = 0.12;
const DOUBLE_FIRE_DUR: f32 = 6.0;
/// Instant score awarded by a ScoreSurge pickup.
const SCORE_SURGE_BONUS: u32 = 500;

/// How long the snap-to-nearest-lane ease waits after the last real
/// movement input before it starts pulling f_lane toward the nearest whole
/// lane. Needs to be long enough to bridge (a) several fixed ticks running
/// back-to-back in one real frame under the JS-side catch-up accumulator
/// (f_lane_delta is consumed after the first of those sees it, so later
/// sub-ticks in the same frame would otherwise look input-less) and (b)
/// ordinary gaps between touchmove-event-driven pad deltas — without this,
/// the snap fights actively-in-progress dragging and movement reads as
/// sluggish/sticky. Short enough that a genuinely idle player still snaps
/// to their lane quickly.
const INPUT_GRACE_S: f32 = 0.12;

/// Energy gained per direct-bullet kill (8 kills to fill), while no shield
/// charge is already banked. Zap kills don't contribute — same "not a skill
/// expression" reasoning as POWERUP_DROP_CHANCE/combo exclusion above.
const ENERGY_PER_KILL: f32 = 1.0 / 8.0;
/// Shield-save grace period, matching the post-respawn invulnerability
/// (game.rs's respawn_timer branch) — without it, two enemies reaching the
/// player in the same tick would kill through the shield instantly.
const SHIELD_SAVE_INVULN: f32 = 1.6;

/// How long the on-player pickup flourish (render.ts's drawPowerUpFlash)
/// stays visible — must match the JS-side POWER_UP_FLASH_DUR constant, same
/// convention as HIT_FLASH_DUR above.
const POWER_UP_FLASH_DUR: f32 = 0.5;

pub fn start_game(seed: u64, viewport: Viewport, difficulty: Difficulty) -> GameState {
    let mut g = crate::entities::new_game(seed, difficulty);
    crate::entities::init_stars(&mut g, viewport);
    setup_level(&mut g, viewport, Some(12));
    g.state = GameStateName::Play;
    g
}

pub fn set_input(g: &mut GameState, input: EngineInput) {
    g.input = input;
}

fn try_fire(g: &mut GameState) {
    if g.player.dead {
        return;
    }
    let cap = if g.double_fire_t > 0.0 { 8 } else { 4 };
    if g.bullets.len() >= cap {
        return; // limit like the original (doubled while double-fire is active)
    }
    g.bullets.push(crate::entities::Bullet {
        lane: g.player.lane,
        z: 0.02,
        speed: 2.6,
        dead: false,
    });
    g.events.push(EngineEvent::Fire);
}

fn try_fire_throttled(g: &mut GameState, dt: f32) {
    g.fire_accum -= dt;
    if g.fire_accum <= 0.0 {
        try_fire(g);
        // Raised together with try_fire's cap above so the higher cap is
        // actually reachable while double-fire is active.
        g.fire_accum = if g.double_fire_t > 0.0 { 0.07 } else { 0.14 };
    }
}

fn spawn_burst(g: &mut GameState, pos: Point, color: ColorKind, n: u32) {
    for _ in 0..n {
        let ang = g.rng.next_f32() * std::f32::consts::PI * 2.0;
        let spd = 60.0 + g.rng.next_f32() * 160.0;
        g.particles.push(Particle {
            x: pos.x,
            y: pos.y,
            vx: ang.cos() * spd,
            vy: ang.sin() * spd,
            life: 0.4 + g.rng.next_f32() * 0.4,
            age: 0.0,
            color,
        });
    }
}

fn do_zap(g: &mut GameState, tube: Tube) {
    if g.zaps == 0 || g.player.dead {
        return;
    }
    g.zaps -= 1;
    g.events.push(EngineEvent::Zap);
    g.zap_flash_t = 0.35;
    // spawn_burst needs &mut g, so collect what we need out of g.enemies
    // first rather than holding a borrow of it across the call.
    let bursts: Vec<(Point, ColorKind)> = g
        .enemies
        .iter()
        .map(|en| (tube.lane_mid(en.lane as f32, en.z), en.color))
        .collect();
    for (pos, color) in bursts {
        spawn_burst(g, pos, color, 10);
        g.score += 20;
        g.kills_this_level += 1;
    }
    g.enemies.clear();
    for sp in g.spikes.iter_mut() {
        if let Some(spike) = sp {
            spike.tip_z = (spike.tip_z + 0.5).min(1.0);
            if spike.tip_z >= 0.98 {
                *sp = None;
            }
        }
    }
}

fn kill_player(g: &mut GameState, tube: Tube) {
    if g.player.invuln > 0.0 || g.player.dead {
        return;
    }
    if g.shield_charges > 0 {
        g.shield_charges -= 1;
        g.energy = 0.0;
        g.player.invuln = SHIELD_SAVE_INVULN;
        g.events.push(EngineEvent::ShieldSave);
        return; // hit fully absorbed — lives/dead/combo/shake_t/respawn untouched
    }
    g.player.dead = true;
    g.lives -= 1;
    g.shake_t = 0.4;
    g.combo_kills = 0;
    g.combo_timer = 0.0;
    // Energy persists through a combo-timeout (idling doesn't drain it) —
    // only an actual unabsorbed hit resets it, same trigger as combo above.
    g.energy = 0.0;
    g.events.push(EngineEvent::Death);
    let pos = tube.lane_mid(g.player.lane as f32, 0.0);
    spawn_burst(g, pos, ColorKind::Cyan, 22);
    // Replaces the prototype's `setTimeout(..., 900)` — ticked below instead,
    // so the engine has no real timers of its own.
    g.respawn_timer = 0.9;
}

pub fn tick(g: &mut GameState, viewport: Viewport) {
    let dt = FIXED_DT;

    // Mirrors the prototype's per-frame `if (game.tube) game.tube.layout();`
    // so the tube tracks live resize/orientation change.
    if let Some(tube) = &mut g.tube {
        tube.layout(viewport);
    }
    g.time += dt;

    if g.state == GameStateName::Trans {
        g.trans_timer += dt;
        if g.trans_timer >= g.trans_dur {
            g.state = GameStateName::Play;
            g.level += 1;
            let next_seg = 12 + (g.level % 4);
            setup_level(g, viewport, Some(next_seg));
        }
        return;
    }
    if g.state != GameStateName::Play {
        return;
    }

    // shake / flash / invuln decay
    if g.shake_t > 0.0 {
        g.shake_t = (g.shake_t - dt).max(0.0);
    }
    if g.flash_t > 0.0 {
        g.flash_t = (g.flash_t - dt).max(0.0);
    }
    if g.zap_flash_t > 0.0 {
        g.zap_flash_t = (g.zap_flash_t - dt).max(0.0);
    }
    if g.power_up_flash_t > 0.0 {
        g.power_up_flash_t = (g.power_up_flash_t - dt).max(0.0);
    }
    if g.player.invuln > 0.0 {
        g.player.invuln = (g.player.invuln - dt).max(0.0);
    }
    if g.combo_timer > 0.0 {
        g.combo_timer = (g.combo_timer - dt).max(0.0);
        if g.combo_timer == 0.0 {
            g.combo_kills = 0;
        }
    }
    if g.double_fire_t > 0.0 {
        g.double_fire_t = (g.double_fire_t - dt).max(0.0);
    }

    // respawn timer — replaces the prototype's setTimeout in killPlayer(); the
    // state stays Play for its whole duration in the original too, so
    // ticking it only in this Play-gated block is equivalent.
    if g.respawn_timer > 0.0 {
        g.respawn_timer = (g.respawn_timer - dt).max(0.0);
        if g.respawn_timer <= 0.0 {
            if g.lives < 0 {
                g.state = GameStateName::Over;
            } else {
                g.player.dead = false;
                g.player.invuln = 1.6;
                g.player.lane = 0;
                g.player.f_lane = 0.0;
            }
        }
    }

    let tube = match g.tube {
        Some(t) => t,
        None => return,
    };

    // input: movement — continuous fLane driven by keyboard here.
    let mv_speed = 9.0; // lanes / sec
    let moving_by_dir = g.input.dir != 0 && !g.player.dead;
    if moving_by_dir {
        let n = tube.n as f32;
        g.player.f_lane += g.input.dir as f32 * mv_speed * dt;
        g.player.f_lane = ((g.player.f_lane % n) + n) % n;
        g.player.lane = tube.wrap(g.player.f_lane.round() as i32);
    }
    // swipe/mouse drive the same field directly, mirroring the original's
    // rotateByPixels: applied once per real frame regardless of dt, not
    // scaled by it, then consumed — a single frame can run several fixed
    // ticks under the accumulator, and this is an edge-triggered delta
    // (like zap_queued below), not a held/rate-limited input like dir.
    let moving_by_pad = g.input.f_lane_delta != 0.0 && !g.player.dead;
    if moving_by_pad {
        let n = tube.n as f32;
        g.player.f_lane += g.input.f_lane_delta;
        g.player.f_lane = ((g.player.f_lane % n) + n) % n;
        g.player.lane = tube.wrap(g.player.f_lane.round() as i32);
    }
    g.input.f_lane_delta = 0.0;
    // pad_active (held for the whole duration of a jog-wheel drag, not just
    // ticks with a nonzero delta) matters as much as moving_by_pad itself —
    // a slow, deliberate drag or a pause between separate flick gestures
    // can go several ticks without producing any delta while the finger is
    // still down, and without this the snap would kick in and fight
    // progress the player hasn't released yet.
    if moving_by_dir || moving_by_pad || g.input.pad_active {
        g.input_grace = INPUT_GRACE_S;
    } else {
        g.input_grace = (g.input_grace - dt).max(0.0);
    }
    // User-requested (2026-08-06): movement itself stays continuous/smooth,
    // but once there's no active movement input, ease fLane the rest of the
    // way to the nearest lane rather than leaving the player resting at
    // whatever fractional lane position it happened to stop at — otherwise
    // the visible player marker can sit visibly off-center from the lane
    // it's about to fire/collide in. Not in the original. Gated on
    // input_grace (see INPUT_GRACE_S), not the current tick's raw
    // moving_by_dir/moving_by_pad, so this doesn't fight movement that's
    // still actively in progress across sub-ticks/touch-event gaps.
    if g.input_grace <= 0.0 && !g.player.dead {
        let n = tube.n as f32;
        let cur = g.player.f_lane;
        let nearest = ((cur.round() % n) + n) % n;
        let mut diff = nearest - cur;
        if diff > n / 2.0 {
            diff -= n;
        } else if diff < -n / 2.0 {
            diff += n;
        }
        const SNAP_RATE: f32 = 14.0; // lanes / sec ease-in rate toward the nearest lane
        if diff.abs() < 0.02 {
            g.player.f_lane = nearest;
        } else {
            g.player.f_lane += diff.signum() * diff.abs().min(SNAP_RATE * dt);
            g.player.f_lane = ((g.player.f_lane % n) + n) % n;
        }
        g.player.lane = tube.wrap(g.player.f_lane.round() as i32);
    }
    if g.input.firing {
        try_fire_throttled(g, dt);
    }
    if g.input.zap_queued {
        do_zap(g, tube);
        // Consume immediately: unlike the original (one update() per real
        // frame), tick() can run several times per real frame to catch up
        // under the fixed-timestep accumulator, and zap is a one-shot
        // edge-triggered action, not a held/rate-limited one like firing.
        g.input.zap_queued = false;
    }

    // bullets
    for b in g.bullets.iter_mut() {
        b.z += b.speed * dt;
    }

    // enemies — climb/rim/planted state machine. Indexed rather than
    // iterator-based since the Bulwark-split case pushes new enemies mid-
    // loop; snapshotting the starting length means newly-split Talons begin
    // their rim-walk next tick rather than possibly this one, which the
    // original's push-during-iterate JS semantics didn't reliably guarantee
    // either way — not a behavior anything depends on.
    let initial_enemy_count = g.enemies.len();
    for i in 0..initial_enemy_count {
        let (kind, lane, z, speed, state, flip_timer) = {
            let en = &g.enemies[i];
            (en.kind, en.lane, en.z, en.speed, en.state, en.flip_timer)
        };

        match state {
            EnemyState::Climb => {
                let new_z = z - speed * dt; // may go < 0 transiently, clamped below
                g.enemies[i].z = new_z;

                if kind == EnemyType::Lancer {
                    let clamped = new_z.max(0.0);
                    match &mut g.spikes[lane as usize] {
                        Some(sp) => sp.tip_z = sp.tip_z.min(clamped),
                        slot @ None => *slot = Some(crate::entities::Spike { tip_z: clamped }),
                    }
                }

                // Strider's "lane walker" identity: instead of climbing a
                // fixed lane like everything else, it hops to a random
                // adjacent lane at intervals while climbing — reusing
                // flip_timer (idle here for every other Climb-state enemy)
                // as the countdown, same field Rim-state reuses for its own
                // direction-decision timing.
                if kind == EnemyType::Strider {
                    let remaining = flip_timer - dt;
                    if remaining <= 0.0 {
                        let dir: i32 = if g.rng.next_f32() < 0.5 { -1 } else { 1 };
                        g.enemies[i].lane = tube.wrap(lane as i32 + dir);
                        g.enemies[i].flip_timer = 0.35 + g.rng.next_f32() * 0.25;
                    } else {
                        g.enemies[i].flip_timer = remaining;
                    }
                }

                if new_z <= 0.0 {
                    g.enemies[i].z = 0.0;
                    match kind {
                        EnemyType::Bulwark => {
                            // transforms into two Talons — it wasn't actually
                            // destroyed by the player, so no score/kill
                            // credit for merely reaching the rim
                            g.enemies[i].dead = true;
                            let color = g.enemies[i].color;
                            let pos = tube.lane_mid(lane as f32, 0.0);
                            spawn_burst(g, pos, color, 12);
                            let l1 = tube.wrap(lane as i32 - 1);
                            let l2 = tube.wrap(lane as i32 + 1);
                            g.enemies.push(Enemy {
                                kind: EnemyType::Talon,
                                lane: l1,
                                z: 0.0,
                                speed: 0.0,
                                state: EnemyState::Rim,
                                flip_timer: 0.3,
                                color: ColorKind::Magenta,
                                dead: false,
                                hp: 1,
                            });
                            g.enemies.push(Enemy {
                                kind: EnemyType::Talon,
                                lane: l2,
                                z: 0.0,
                                speed: 0.0,
                                state: EnemyState::Rim,
                                flip_timer: 0.3,
                                color: ColorKind::Magenta,
                                dead: false,
                                hp: 1,
                            });
                        }
                        EnemyType::Lancer => {
                            // plants at the rim as a stationary target — it
                            // must be shot down, it does not auto-clear, so
                            // the level can't complete around it
                            g.enemies[i].state = EnemyState::Planted;
                        }
                        // Warden and Strider join the rim-hunt like Talon
                        // (not the passive Lancer-plant) — a half-killed
                        // Warden should stay a threat, and Strider's erratic
                        // lane-walk was only ever a Climb-phase trait, not a
                        // permanent identity.
                        EnemyType::Talon | EnemyType::Warden | EnemyType::Strider => {
                            g.enemies[i].state = EnemyState::Rim;
                            g.enemies[i].flip_timer = 0.35;
                        }
                    }
                }
            }
            EnemyState::Rim => {
                g.enemies[i].flip_timer -= dt;
                if lane == g.player.lane {
                    kill_player(g, tube);
                }
                if g.enemies[i].flip_timer <= 0.0 {
                    g.enemies[i].flip_timer = 0.32;
                    let diff = tube.n as i32;
                    let mut d = g.player.lane as i32 - lane as i32;
                    // shortest direction around the ring
                    d = ((d % diff) + diff) % diff;
                    let dir2: i32 = if d == 0 {
                        0
                    } else if d <= diff / 2 {
                        1
                    } else {
                        -1
                    };
                    if dir2 != 0 {
                        g.enemies[i].lane = tube.wrap(lane as i32 + dir2);
                    }
                    if g.enemies[i].lane == g.player.lane {
                        kill_player(g, tube);
                    }
                }
            }
            EnemyState::Planted => {
                // stationary target, no per-frame behavior — doesn't hunt
                // the player, just sits at the rim until shot down.
            }
        }
    }
    g.enemies.retain(|e| !e.dead);

    // bullet vs enemy — checked *before* bullet vs spike, so a kill shot on
    // a planted Lancer (which sits exactly at the tip of its own spike)
    // lands on the enemy instead of being eaten by the spike collision
    // below. Sequential within this single pass (dead-flags are checked and
    // set in the same loop) so pairing matches the original's semantics;
    // only the actual mutation/particle-spawn is deferred to a second pass
    // to satisfy the borrow checker.
    let mut bullet_dead = vec![false; g.bullets.len()];
    let mut local_hp: Vec<i32> = g.enemies.iter().map(|e| e.hp).collect();
    // pos, color, pts, lane, kind — lane feeds #4b's power-up drop-roll,
    // kind credits Warden kills to the run counter achievements reads.
    let mut hits: Vec<(Point, ColorKind, u32, u32, EnemyType)> = Vec::new();
    let mut damaged: Vec<usize> = Vec::new();
    for (bi, b) in g.bullets.iter().enumerate() {
        for (ei, en) in g.enemies.iter().enumerate() {
            if bullet_dead[bi] || local_hp[ei] <= 0 {
                continue;
            }
            if b.lane == en.lane && (b.z - en.z).abs() < 0.06 {
                bullet_dead[bi] = true;
                local_hp[ei] -= 1;
                if local_hp[ei] <= 0 {
                    let pts = match en.kind {
                        EnemyType::Talon => 150,
                        EnemyType::Bulwark => 100,
                        EnemyType::Lancer => 50,
                        EnemyType::Warden => 250,
                        // Harder to line up a shot on mid-climb than a
                        // straight-line Talon, worth a modest premium.
                        EnemyType::Strider => 175,
                    };
                    hits.push((
                        tube.lane_mid(en.lane as f32, en.z),
                        en.color,
                        pts,
                        en.lane,
                        en.kind,
                    ));
                } else {
                    damaged.push(ei);
                }
            }
        }
    }
    for (ei, hp) in local_hp.into_iter().enumerate() {
        g.enemies[ei].hp = hp;
        if hp <= 0 {
            g.enemies[ei].dead = true;
        }
    }
    for (bi, dead) in bullet_dead.iter().enumerate() {
        if *dead {
            g.bullets[bi].dead = true;
        }
    }
    // Non-lethal hits (a Warden surviving its first bullet) get a small
    // feedback burst but no score/kill/combo credit.
    for ei in damaged {
        let (pos, color) = {
            let en = &g.enemies[ei];
            (tube.lane_mid(en.lane as f32, en.z), en.color)
        };
        spawn_burst(g, pos, color, 4);
        g.events.push(EngineEvent::Hit);
    }
    for (pos, color, pts, lane, kind) in hits {
        g.combo_kills += 1;
        g.combo_timer = COMBO_WINDOW;
        let mult = (1 + (g.combo_kills - 1) / COMBO_STEP).min(COMBO_MULT_CAP);
        g.score += pts * mult;
        g.kills_this_level += 1;
        if kind == EnemyType::Warden {
            g.wardens_killed_this_run += 1;
        }
        // Combo-fed shield charge — capped at 1 banked charge for now, so
        // kills beyond a full bar simply don't add further energy.
        if g.shield_charges == 0 {
            g.energy = (g.energy + ENERGY_PER_KILL).min(1.0);
            if g.energy >= 1.0 {
                g.shield_charges = 1;
            }
        }
        spawn_burst(g, pos, color, 10);
        g.events.push(EngineEvent::Hit);
        g.flash_t = HIT_FLASH_DUR;
        if g.rng.next_f32() < POWERUP_DROP_CHANCE {
            // Weighted so the two original kinds stay the common case;
            // Shield and especially ExtraLife are meant to feel like a
            // notable find, not a routine one.
            let roll = g.rng.next_f32();
            let pu_kind = if roll < 0.32 {
                PowerUpKind::DoubleFire
            } else if roll < 0.64 {
                PowerUpKind::BonusZap
            } else if roll < 0.89 {
                PowerUpKind::ScoreSurge
            } else if roll < 0.97 {
                PowerUpKind::Shield
            } else {
                PowerUpKind::ExtraLife
            };
            g.power_ups.push(PowerUp {
                kind: pu_kind,
                lane,
                z: 1.0,
                speed: POWERUP_SPEED,
                dead: false,
            });
        }
    }
    g.bullets.retain(|b| !b.dead);
    g.enemies.retain(|e| !e.dead);

    // bullet vs spike — only bullets that survived the enemy check above.
    // Processed sequentially (bullet array order, via a local per-lane tipZ
    // snapshot updated as we go) since multiple bullets can share a lane
    // within one tick, and each hit advances that lane's spike before the
    // next bullet in the same lane is checked — matching the original's
    // single sequential pass exactly, not a batch that would let two
    // same-frame bullets in one lane both score off the pre-hit tipZ.
    let mut local_tip_z: Vec<Option<f32>> =
        g.spikes.iter().map(|sp| sp.map(|s| s.tip_z)).collect();
    let mut bullet_dead = vec![false; g.bullets.len()];
    let mut spike_bursts: Vec<Point> = Vec::new();
    for (bi, b) in g.bullets.iter().enumerate() {
        let lane = b.lane as usize;
        if let Some(tip_z) = local_tip_z[lane] {
            if b.z >= tip_z {
                bullet_dead[bi] = true;
                let new_tip_z = (tip_z + 0.22).min(1.0);
                spike_bursts.push(tube.lane_mid(lane as f32, new_tip_z));
                local_tip_z[lane] = if new_tip_z >= 0.97 {
                    None
                } else {
                    Some(new_tip_z)
                };
            }
        }
    }
    for (lane, tz) in local_tip_z.into_iter().enumerate() {
        g.spikes[lane] = tz.map(|tip_z| crate::entities::Spike { tip_z });
    }
    let mut spike_hit_count = 0u32;
    for (bi, dead) in bullet_dead.iter().enumerate() {
        if *dead {
            g.bullets[bi].dead = true;
            spike_hit_count += 1;
        }
    }
    g.score += 5 * spike_hit_count;
    for pos in spike_bursts {
        spawn_burst(g, pos, ColorKind::Amber, 4);
    }
    g.bullets.retain(|b| !b.dead && b.z < 1.05);

    // power-ups — climb like enemies but have no state machine: reaching
    // the rim uncollected just loses the pickup.
    for pu in g.power_ups.iter_mut() {
        pu.z -= pu.speed * dt;
        if pu.z <= 0.0 {
            if pu.lane == g.player.lane && !g.player.dead {
                // power_up_flash_kind matches lib.rs's power_up_type_code()
                // mapping (kept independent here since this is a transient
                // render hint, not the same concept as that getter's
                // power-up-in-flight list).
                match pu.kind {
                    PowerUpKind::DoubleFire => {
                        g.double_fire_t = DOUBLE_FIRE_DUR;
                        g.power_up_flash_kind = 0;
                    }
                    PowerUpKind::BonusZap => {
                        g.zaps += 1;
                        g.power_up_flash_kind = 1;
                    }
                    PowerUpKind::Shield => {
                        // A charge is already capped at 1 (see the combo-fed
                        // Energy mechanic) — collecting one while already
                        // banked is a (rare, bad-luck) no-op rather than
                        // stacking, same as any other maxed pickup.
                        if g.shield_charges == 0 {
                            g.shield_charges = 1;
                            g.energy = 1.0;
                        }
                        g.power_up_flash_kind = 2;
                    }
                    PowerUpKind::ExtraLife => {
                        g.lives += 1;
                        g.power_up_flash_kind = 3;
                    }
                    PowerUpKind::ScoreSurge => {
                        g.score += SCORE_SURGE_BONUS;
                        g.power_up_flash_kind = 4;
                    }
                }
                g.power_up_flash_t = POWER_UP_FLASH_DUR;
                g.power_ups_collected_this_run += 1;
                g.events.push(EngineEvent::PowerUp);
            }
            pu.dead = true;
        }
    }
    g.power_ups.retain(|p| !p.dead);

    // spawn logic
    if g.kills_this_level < g.kills_needed {
        g.spawn_timer -= dt;
        if g.spawn_timer <= 0.0 && g.enemies.len() < 10 {
            spawn_enemy(g);
            g.spawn_timer = g.spawn_interval;
        }
    } else if g.enemies.is_empty() {
        if g.zaps > 0 {
            g.score += g.zaps * ZAP_BANK_BONUS;
            g.zaps = 0;
        }
        g.state = GameStateName::Trans;
        g.trans_timer = 0.0;
        g.old_tube = g.tube;
        let next_level = g.level + 1;
        let is_portrait = viewport.h >= viewport.w;
        let n_shape = shape_for_level(next_level, is_portrait);
        let n_far_point = n_shape == Shape::Spike || next_level.is_multiple_of(4);
        let n_seg = 12 + (next_level % 4);
        let mut next_tube = Tube::new(n_seg, n_shape, n_far_point);
        next_tube.layout(viewport);
        g.next_tube = Some(next_tube);
        g.events.push(EngineEvent::Level);
    }

    // particles
    for p in g.particles.iter_mut() {
        p.age += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.94;
        p.vy *= 0.94;
    }
    g.particles.retain(|p| p.age < p.life);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::entities::{Bullet, Spike};

    const VIEWPORT: Viewport = Viewport {
        w: 800.0,
        h: 600.0,
        is_touch: false,
    };

    // Minimal valid Play-state fixture. spawn_timer is set far in the future
    // so incidental enemy spawns (rng-driven) don't leak into tests that
    // aren't about spawning — each test overrides only what it's asserting.
    fn make_state() -> GameState {
        let mut tube = Tube::new(16, Shape::Circle, false);
        tube.layout(VIEWPORT);
        let mut g = crate::entities::new_game(42, Difficulty::Classic);
        g.tube = Some(tube);
        g.state = GameStateName::Play;
        g.spawn_timer = 999.0;
        g.spikes = vec![None; 16];
        g
    }

    // Preserved-behavior item 3: bullet-vs-enemy resolves before bullet-vs-spike.
    #[test]
    fn bullet_before_spike_kills_planted_lancer_without_spike_eating_the_bullet() {
        let mut g = make_state();
        g.enemies.push(Enemy {
            kind: EnemyType::Lancer,
            lane: 0,
            z: 0.5,
            speed: 0.0,
            state: EnemyState::Planted,
            flip_timer: 0.0,
            color: ColorKind::Amber,
            dead: false,
            hp: 1,
        });
        g.bullets.push(Bullet {
            lane: 0,
            z: 0.47,
            speed: 0.0,
            dead: false,
        });
        g.spikes[0] = Some(Spike { tip_z: 0.5 });

        tick(&mut g, VIEWPORT);

        assert_eq!(g.enemies.len(), 0, "the lancer should have died");
        assert_eq!(
            g.spikes[0].map(|s| s.tip_z),
            Some(0.5),
            "the spike must be untouched — the bullet should never have reached it"
        );
        assert!(g.score > 0);
    }

    // Preserved-behavior item 4: Lancers plant at the rim instead of dying.
    #[test]
    fn lancer_plants_instead_of_dying_on_reaching_the_rim() {
        let mut g = make_state();
        g.enemies.push(Enemy {
            kind: EnemyType::Lancer,
            lane: 2,
            z: 0.01,
            speed: 1.0,
            state: EnemyState::Climb,
            flip_timer: 0.0,
            color: ColorKind::Amber,
            dead: false,
            hp: 1,
        });

        tick(&mut g, VIEWPORT); // z: 0.01 - 1*FIXED_DT < 0

        assert_eq!(g.enemies.len(), 1);
        assert_eq!(g.enemies[0].state, EnemyState::Planted);
        assert!(!g.enemies[0].dead);
    }

    // Preserved-behavior item 4: Bulwarks reaching the rim score nothing and
    // split into two Talons.
    #[test]
    fn bulwark_reaching_rim_scores_nothing_and_splits_into_two_talons() {
        let mut g = make_state();
        g.enemies.push(Enemy {
            kind: EnemyType::Bulwark,
            lane: 3,
            z: 0.01,
            speed: 1.0,
            state: EnemyState::Climb,
            flip_timer: 0.0,
            color: ColorKind::Green,
            dead: false,
            hp: 1,
        });
        let score_before = g.score;
        let kills_before = g.kills_this_level;

        tick(&mut g, VIEWPORT); // z crosses <= 0, same as the lancer test above

        assert_eq!(g.score, score_before, "reaching the rim isn't a kill");
        assert_eq!(g.kills_this_level, kills_before);
        assert_eq!(
            g.enemies.iter().filter(|e| e.kind == EnemyType::Talon).count(),
            2
        );
        assert!(!g.enemies.iter().any(|e| e.kind == EnemyType::Bulwark));
    }

    // Preserved-behavior item 2: continuous fractional fLane.
    #[test]
    fn keyboard_movement_accumulates_flane_continuously_under_fixed_timestep() {
        let mut g = make_state();
        set_input(
            &mut g,
            EngineInput {
                dir: 1,
                f_lane_delta: 0.0,
                firing: false,
                zap_queued: false,
                pad_active: false,
            },
        );
        let steps = 15; // 15 * FIXED_DT (1/60) = 0.25s of sustained movement
        for _ in 0..steps {
            tick(&mut g, VIEWPORT);
        }

        // mvSpeed is 9 lanes/sec, so 0.25s of movement is ~2.25 lanes of travel
        assert!(
            (g.player.f_lane - 2.25).abs() < 0.1,
            "expected f_lane near 2.25, got {}",
            g.player.f_lane
        );
        // lane is always the nearest whole lane to the continuous position
        let tube = g.tube.unwrap();
        assert_eq!(g.player.lane, tube.wrap(g.player.f_lane.round() as i32));
    }

    #[test]
    fn snap_to_lane_waits_for_the_input_grace_window_before_easing_back() {
        let mut g = make_state();
        // f_lane_delta arrives already in lane units (JS does the
        // pixels-per-lane conversion before calling set_input) — 0.3 lanes,
        // well under the half-lane snap threshold, so if the snap weren't
        // grace-gated, the very next tick (which sees f_lane_delta already
        // consumed back to 0.0) would immediately start undoing it back to
        // 0 instead of holding.
        set_input(
            &mut g,
            EngineInput {
                dir: 0,
                f_lane_delta: 0.3,
                firing: false,
                zap_queued: false,
                pad_active: false,
            },
        );
        tick(&mut g, VIEWPORT);
        let after_input = g.player.f_lane;
        assert!(after_input > 0.0);

        set_input(
            &mut g,
            EngineInput {
                dir: 0,
                f_lane_delta: 0.0,
                firing: false,
                zap_queued: false,
                pad_active: false,
            },
        );
        tick(&mut g, VIEWPORT);
        assert_eq!(
            g.player.f_lane, after_input,
            "snap must not ease back while still inside the input grace window"
        );

        // Run well past the grace window with no further input.
        let steps = (INPUT_GRACE_S / FIXED_DT).ceil() as u32 + 2;
        for _ in 0..steps {
            tick(&mut g, VIEWPORT);
        }
        assert_eq!(
            g.player.f_lane, 0.0,
            "once the grace window lapses, snap eases back to the nearest lane"
        );
    }

    #[test]
    fn snap_stays_suppressed_while_pad_is_held_even_across_ticks_with_no_delta() {
        // Mirrors a real jog-wheel drag: a burst of delta, then several
        // ticks where the finger is still down (pad_active) but happened
        // not to produce a fresh delta that tick (a slow drag, or a brief
        // pause mid-gesture) — snap must not creep in during those ticks,
        // only after the pad is actually released.
        let mut g = make_state();
        set_input(
            &mut g,
            EngineInput {
                dir: 0,
                f_lane_delta: 0.3,
                firing: false,
                zap_queued: false,
                pad_active: true,
            },
        );
        tick(&mut g, VIEWPORT);
        let after_input = g.player.f_lane;
        assert!(after_input > 0.0);

        // Held down, no new delta, for well longer than INPUT_GRACE_S alone
        // would cover — this is exactly the case moving_by_pad-only gating
        // got wrong.
        set_input(
            &mut g,
            EngineInput {
                dir: 0,
                f_lane_delta: 0.0,
                firing: false,
                zap_queued: false,
                pad_active: true,
            },
        );
        let steps = (INPUT_GRACE_S / FIXED_DT).ceil() as u32 + 10;
        for _ in 0..steps {
            tick(&mut g, VIEWPORT);
        }
        assert_eq!(
            g.player.f_lane, after_input,
            "snap must not activate while the pad is still held, regardless of how long since the last delta"
        );

        // Release — now the grace window (measured from release) applies
        // and it should snap.
        set_input(
            &mut g,
            EngineInput {
                dir: 0,
                f_lane_delta: 0.0,
                firing: false,
                zap_queued: false,
                pad_active: false,
            },
        );
        for _ in 0..steps {
            tick(&mut g, VIEWPORT);
        }
        assert_eq!(g.player.f_lane, 0.0, "releasing the pad lets the snap resume after its grace window");
    }

    #[test]
    fn leftover_zaps_convert_to_score_bonus_on_level_complete() {
        let mut g = make_state();
        g.zaps = 2;
        g.kills_this_level = g.kills_needed; // trigger the level-complete branch
        let score_before = g.score;

        tick(&mut g, VIEWPORT);

        assert_eq!(g.state, GameStateName::Trans);
        assert_eq!(g.score, score_before + 100);
        assert_eq!(g.zaps, 0);
    }

    #[test]
    fn warden_survives_first_hit_and_dies_on_second() {
        let mut g = make_state();
        g.enemies.push(Enemy {
            kind: EnemyType::Warden,
            lane: 0,
            z: 0.5,
            speed: 0.0,
            state: EnemyState::Climb,
            flip_timer: 999.0,
            color: ColorKind::Violet,
            dead: false,
            hp: 2,
        });
        g.bullets.push(Bullet {
            lane: 0,
            z: 0.47,
            speed: 0.0,
            dead: false,
        });
        let score_before = g.score;

        tick(&mut g, VIEWPORT);

        assert_eq!(g.enemies.len(), 1, "warden should survive the first hit");
        assert_eq!(g.enemies[0].hp, 1);
        assert_eq!(g.score, score_before, "no score credit for a non-lethal hit");
        assert_eq!(g.wardens_killed_this_run, 0);

        g.bullets.push(Bullet {
            lane: 0,
            z: 0.47,
            speed: 0.0,
            dead: false,
        });
        tick(&mut g, VIEWPORT);

        assert_eq!(g.enemies.len(), 0, "warden should die on the second hit");
        assert_eq!(g.score, score_before + 250);
        assert_eq!(g.wardens_killed_this_run, 1);
    }

    #[test]
    fn spawn_enemy_never_produces_warden_before_level_3() {
        let mut g = make_state();
        g.level = 2;
        for _ in 0..500 {
            spawn_enemy(&mut g);
        }
        assert!(
            !g.enemies.iter().any(|e| e.kind == EnemyType::Warden),
            "Warden must not spawn before level 3"
        );
    }

    #[test]
    fn spawn_enemy_never_produces_strider_before_level_2() {
        let mut g = make_state();
        g.level = 1;
        for _ in 0..500 {
            spawn_enemy(&mut g);
        }
        assert!(
            !g.enemies.iter().any(|e| e.kind == EnemyType::Strider),
            "Strider must not spawn before level 2"
        );
    }

    #[test]
    fn strider_shifts_to_an_adjacent_lane_while_climbing() {
        let mut g = make_state();
        g.enemies.push(Enemy {
            kind: EnemyType::Strider,
            lane: 4,
            z: 0.9,
            speed: 0.0, // isolate the lane-shift from also crossing z<=0
            state: EnemyState::Climb,
            flip_timer: 0.005, // less than FIXED_DT (1/60s), guaranteed to fire this tick
            color: ColorKind::Crimson,
            dead: false,
            hp: 1,
        });

        tick(&mut g, VIEWPORT);

        let lane_after = g.enemies[0].lane;
        assert_ne!(lane_after, 4, "strider should have hopped off its spawn lane");
        assert!(
            lane_after == 3 || lane_after == 5,
            "strider should only move to an *adjacent* lane, got {lane_after}"
        );
        assert!(g.enemies[0].flip_timer > 0.0, "flip_timer should have been reset after the shift");
    }

    #[test]
    fn strider_joins_rim_hunt_like_talon_on_reaching_the_rim() {
        let mut g = make_state();
        g.enemies.push(Enemy {
            kind: EnemyType::Strider,
            lane: 2,
            z: 0.01,
            speed: 1.0,
            state: EnemyState::Climb,
            flip_timer: 999.0, // don't also trigger a lane-shift this tick
            color: ColorKind::Crimson,
            dead: false,
            hp: 1,
        });

        tick(&mut g, VIEWPORT); // z: 0.01 - 1*FIXED_DT < 0

        assert_eq!(g.enemies.len(), 1);
        assert_eq!(g.enemies[0].state, EnemyState::Rim);
        assert!(!g.enemies[0].dead);
    }

    #[test]
    fn combo_multiplier_steps_up_at_the_fourth_kill_in_a_streak() {
        let mut g = make_state();
        for i in 0..4u32 {
            g.enemies.push(Enemy {
                kind: EnemyType::Talon,
                lane: 0,
                z: 0.5,
                speed: 0.0,
                state: EnemyState::Climb,
                flip_timer: 999.0,
                color: ColorKind::Magenta,
                dead: false,
                hp: 1,
            });
            g.bullets.push(Bullet {
                lane: 0,
                z: 0.47,
                speed: 0.0,
                dead: false,
            });
            let score_before = g.score;
            tick(&mut g, VIEWPORT);
            let gained = g.score - score_before;
            if i < 3 {
                assert_eq!(gained, 150, "kill #{} should be at x1", i + 1);
            } else {
                assert_eq!(gained, 300, "4th kill in the streak should be at x2");
            }
        }
        assert_eq!(g.combo_kills, 4);
    }

    #[test]
    fn combo_resets_after_window_expires_with_no_further_kills() {
        let mut g = make_state();
        g.enemies.push(Enemy {
            kind: EnemyType::Talon,
            lane: 0,
            z: 0.5,
            speed: 0.0,
            state: EnemyState::Climb,
            flip_timer: 999.0,
            color: ColorKind::Magenta,
            dead: false,
            hp: 1,
        });
        g.bullets.push(Bullet {
            lane: 0,
            z: 0.47,
            speed: 0.0,
            dead: false,
        });
        tick(&mut g, VIEWPORT);
        assert_eq!(g.combo_kills, 1);

        let steps = (COMBO_WINDOW / FIXED_DT).ceil() as u32 + 2;
        for _ in 0..steps {
            tick(&mut g, VIEWPORT);
        }
        assert_eq!(g.combo_kills, 0);
    }

    #[test]
    fn taking_damage_resets_combo_immediately() {
        let mut g = make_state();
        g.combo_kills = 5;
        g.combo_timer = 1.0;
        let tube = g.tube.unwrap();
        kill_player(&mut g, tube);
        assert_eq!(g.combo_kills, 0);
        assert_eq!(g.combo_timer, 0.0);
    }

    #[test]
    fn zap_kills_do_not_affect_combo() {
        let mut g = make_state();
        g.combo_kills = 2;
        g.combo_timer = 1.0;
        g.zaps = 1;
        g.enemies.push(Enemy {
            kind: EnemyType::Talon,
            lane: 0,
            z: 0.5,
            speed: 0.0,
            state: EnemyState::Climb,
            flip_timer: 999.0,
            color: ColorKind::Magenta,
            dead: false,
            hp: 1,
        });
        let tube = g.tube.unwrap();
        do_zap(&mut g, tube);
        assert_eq!(g.combo_kills, 2, "zap kills must not build or reset the combo");
        assert_eq!(g.enemies.len(), 0, "zap should have cleared enemies");
    }

    fn push_lane0_talon(g: &mut GameState) {
        g.enemies.push(Enemy {
            kind: EnemyType::Talon,
            lane: 0,
            z: 0.5,
            speed: 0.0,
            state: EnemyState::Climb,
            flip_timer: 999.0,
            color: ColorKind::Magenta,
            dead: false,
            hp: 1,
        });
        g.bullets.push(Bullet {
            lane: 0,
            z: 0.47,
            speed: 0.0,
            dead: false,
        });
    }

    #[test]
    fn energy_accumulates_with_direct_bullet_kills() {
        let mut g = make_state();
        let mut prev = 0.0;
        for _ in 0..4u32 {
            push_lane0_talon(&mut g);
            tick(&mut g, VIEWPORT);
            assert!(g.energy > prev, "energy should increase on each direct-bullet kill");
            prev = g.energy;
        }
        assert!((prev - 4.0 * ENERGY_PER_KILL).abs() < 1e-4);
    }

    #[test]
    fn zap_kills_do_not_build_energy() {
        let mut g = make_state();
        g.zaps = 1;
        g.enemies.push(Enemy {
            kind: EnemyType::Talon,
            lane: 0,
            z: 0.5,
            speed: 0.0,
            state: EnemyState::Climb,
            flip_timer: 999.0,
            color: ColorKind::Magenta,
            dead: false,
            hp: 1,
        });
        let tube = g.tube.unwrap();
        do_zap(&mut g, tube);
        assert_eq!(g.energy, 0.0, "zap kills must not build energy");
        assert_eq!(g.shield_charges, 0);
    }

    #[test]
    fn full_energy_grants_one_shield_charge_and_stops_accruing() {
        let mut g = make_state();
        for _ in 0..8u32 {
            push_lane0_talon(&mut g);
            tick(&mut g, VIEWPORT);
        }
        assert_eq!(g.shield_charges, 1);
        assert!((g.energy - 1.0).abs() < 1e-4);

        // A kill beyond the cap shouldn't add further energy/charges while
        // one is already banked.
        push_lane0_talon(&mut g);
        tick(&mut g, VIEWPORT);
        assert_eq!(g.shield_charges, 1);
        assert!((g.energy - 1.0).abs() < 1e-4);
    }

    #[test]
    fn banked_shield_absorbs_next_hit_instead_of_losing_a_life() {
        let mut g = make_state();
        g.shield_charges = 1;
        g.energy = 1.0;
        let lives_before = g.lives;
        let tube = g.tube.unwrap();
        kill_player(&mut g, tube);
        assert_eq!(g.lives, lives_before, "a banked shield must absorb the hit, not cost a life");
        assert!(!g.player.dead);
        assert_eq!(g.shield_charges, 0);
        assert_eq!(g.energy, 0.0);
        assert!(
            g.events.iter().any(|e| *e == EngineEvent::ShieldSave),
            "expected a ShieldSave event"
        );
        assert!(!g.events.iter().any(|e| *e == EngineEvent::Death));
    }

    #[test]
    fn shield_save_grants_brief_invulnerability() {
        let mut g = make_state();
        g.shield_charges = 1;
        let tube = g.tube.unwrap();
        kill_player(&mut g, tube);
        assert!(
            g.player.invuln > 0.0,
            "shield-save must grant a grace period, or a second hit in the same tick kills through it"
        );
    }

    #[test]
    fn energy_persists_through_combo_timeout_but_resets_only_on_unabsorbed_hit() {
        let mut g = make_state();
        push_lane0_talon(&mut g);
        tick(&mut g, VIEWPORT);
        let energy_after_kill = g.energy;
        assert!(energy_after_kill > 0.0);

        let steps = (COMBO_WINDOW / FIXED_DT).ceil() as u32 + 2;
        for _ in 0..steps {
            tick(&mut g, VIEWPORT);
        }
        assert_eq!(g.combo_kills, 0, "combo should have timed out");
        assert_eq!(g.energy, energy_after_kill, "energy must survive a combo timeout");

        let tube = g.tube.unwrap();
        kill_player(&mut g, tube);
        assert_eq!(g.energy, 0.0, "an unabsorbed hit must reset energy");
    }

    #[test]
    fn powerup_double_fire_collected_when_player_shares_its_lane() {
        let mut g = make_state();
        g.player.lane = 0;
        g.power_ups.push(PowerUp {
            kind: PowerUpKind::DoubleFire,
            lane: 0,
            z: 0.005,
            speed: 1.0,
            dead: false,
        });
        tick(&mut g, VIEWPORT);
        assert!(g.power_ups.is_empty());
        assert!(g.double_fire_t > 0.0);
        assert_eq!(g.power_ups_collected_this_run, 1);
        assert!(g.power_up_flash_t > 0.0, "collecting a power-up should trigger the on-player flourish");
        assert_eq!(g.power_up_flash_kind, 0, "0 = DoubleFire");
    }

    #[test]
    fn powerup_bonus_zap_increments_zaps_on_collection() {
        let mut g = make_state();
        g.player.lane = 0;
        g.zaps = 1;
        g.power_ups.push(PowerUp {
            kind: PowerUpKind::BonusZap,
            lane: 0,
            z: 0.005,
            speed: 1.0,
            dead: false,
        });
        tick(&mut g, VIEWPORT);
        assert_eq!(g.zaps, 2);
        assert_eq!(g.power_ups_collected_this_run, 1);
        assert!(g.power_up_flash_t > 0.0);
        assert_eq!(g.power_up_flash_kind, 1, "1 = BonusZap");
    }

    #[test]
    fn powerup_flash_decays_and_expires_after_its_duration() {
        let mut g = make_state();
        g.player.lane = 0;
        g.power_ups.push(PowerUp {
            kind: PowerUpKind::BonusZap,
            lane: 0,
            z: 0.005,
            speed: 1.0,
            dead: false,
        });
        tick(&mut g, VIEWPORT);
        let flash_after_pickup = g.power_up_flash_t;
        assert!(flash_after_pickup > 0.0);

        let steps = (POWER_UP_FLASH_DUR / FIXED_DT).ceil() as u32 + 2;
        for _ in 0..steps {
            tick(&mut g, VIEWPORT);
        }
        assert_eq!(g.power_up_flash_t, 0.0);
    }

    #[test]
    fn powerup_shield_grants_a_charge_when_none_is_banked() {
        let mut g = make_state();
        g.player.lane = 0;
        g.power_ups.push(PowerUp {
            kind: PowerUpKind::Shield,
            lane: 0,
            z: 0.005,
            speed: 1.0,
            dead: false,
        });
        tick(&mut g, VIEWPORT);
        assert_eq!(g.shield_charges, 1);
        assert_eq!(g.energy, 1.0);
        assert_eq!(g.power_up_flash_kind, 2);
    }

    #[test]
    fn powerup_shield_is_a_no_op_when_a_charge_is_already_banked() {
        let mut g = make_state();
        g.player.lane = 0;
        g.shield_charges = 1;
        g.energy = 1.0;
        g.power_ups.push(PowerUp {
            kind: PowerUpKind::Shield,
            lane: 0,
            z: 0.005,
            speed: 1.0,
            dead: false,
        });
        tick(&mut g, VIEWPORT);
        assert_eq!(g.shield_charges, 1, "shield cap is 1 — collecting another shouldn't stack");
        // Still collected (and still flashes) even though the effect no-ops.
        assert_eq!(g.power_ups_collected_this_run, 1);
        assert!(g.power_up_flash_t > 0.0);
    }

    #[test]
    fn powerup_extra_life_increments_lives() {
        let mut g = make_state();
        g.player.lane = 0;
        let lives_before = g.lives;
        g.power_ups.push(PowerUp {
            kind: PowerUpKind::ExtraLife,
            lane: 0,
            z: 0.005,
            speed: 1.0,
            dead: false,
        });
        tick(&mut g, VIEWPORT);
        assert_eq!(g.lives, lives_before + 1);
        assert_eq!(g.power_up_flash_kind, 3);
    }

    #[test]
    fn powerup_score_surge_awards_instant_bonus() {
        let mut g = make_state();
        g.player.lane = 0;
        let score_before = g.score;
        g.power_ups.push(PowerUp {
            kind: PowerUpKind::ScoreSurge,
            lane: 0,
            z: 0.005,
            speed: 1.0,
            dead: false,
        });
        tick(&mut g, VIEWPORT);
        assert_eq!(g.score, score_before + SCORE_SURGE_BONUS);
        assert_eq!(g.power_up_flash_kind, 4);
    }

    #[test]
    fn powerup_missed_when_player_not_in_lane_is_simply_lost() {
        let mut g = make_state();
        g.player.lane = 0;
        g.power_ups.push(PowerUp {
            kind: PowerUpKind::BonusZap,
            lane: 5,
            z: 0.005,
            speed: 1.0,
            dead: false,
        });
        let zaps_before = g.zaps;
        tick(&mut g, VIEWPORT);
        assert!(g.power_ups.is_empty());
        assert_eq!(g.zaps, zaps_before);
        assert_eq!(g.power_ups_collected_this_run, 0);
        assert_eq!(g.power_up_flash_t, 0.0, "a missed power-up shouldn't trigger the pickup flourish");
    }

    #[test]
    fn double_fire_raises_bullet_cap_and_fire_rate() {
        let mut g = make_state();
        g.double_fire_t = DOUBLE_FIRE_DUR;
        set_input(
            &mut g,
            EngineInput {
                dir: 0,
                f_lane_delta: 0.0,
                firing: true,
                zap_queued: false,
                pad_active: false,
            },
        );
        // Double-fire's 0.07s interval fires roughly every 5 ticks; the
        // first bullet (speed 2.6, cap-out at z>=1.05) doesn't expire until
        // ~tick 25, so 23 ticks reliably lands a 5th shot while all 5 are
        // still in flight.
        for _ in 0..23 {
            tick(&mut g, VIEWPORT);
        }
        assert!(
            g.bullets.len() > 4,
            "double-fire should allow more than 4 concurrent bullets, got {}",
            g.bullets.len()
        );
    }
}
