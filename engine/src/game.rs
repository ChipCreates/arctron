// Game state machine and the per-tick simulation step. Ported from the TS
// engine's game.ts (itself ported from vortex.html's update(), tryFire(),
// doZap(), spawnBurst(), killPlayer()) — now stepped on a fixed timestep
// instead of a variable one (PLAN.md architecture revision).
//
// The 7 behaviors from the original brief that must be preserved exactly
// are called out inline at the point they're implemented, below.
use crate::entities::{
    setup_level, spawn_enemy, ColorKind, EngineInput, Enemy, EnemyState, EnemyType, EngineEvent,
    GameState, GameStateName, Particle,
};
use crate::tube::{Point, Shape, Tube, Viewport, SHAPES};

/// Baked-in fixed simulation step. The accumulator that decides *how many*
/// times to call `tick()` per real frame lives on the JS side
/// (GameCanvas.tsx), per AGENTS.md's fixed-timestep rule.
pub const FIXED_DT: f32 = 1.0 / 60.0;

/// Phase 5 hit-stop: brief white flash on an enemy kill, timed to roughly
/// coincide with GameCanvas.tsx's ~40ms real-time freeze on the same event
/// (`flash_t` was ported from the original's dormant, never-set field —
/// see entities.rs).
const HIT_FLASH_DUR: f32 = 0.08;

pub fn start_game(seed: u64, viewport: Viewport) -> GameState {
    let mut g = crate::entities::new_game(seed);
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
    if g.bullets.len() >= 4 {
        return; // limit like the original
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
        g.fire_accum = 0.14;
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
    g.player.dead = true;
    g.lives -= 1;
    g.shake_t = 0.4;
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
    if g.player.invuln > 0.0 {
        g.player.invuln = (g.player.invuln - dt).max(0.0);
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
    // User-requested (2026-08-06): movement itself stays continuous/smooth,
    // but once there's no active movement input, ease fLane the rest of the
    // way to the nearest lane rather than leaving the player resting at
    // whatever fractional lane position it happened to stop at — otherwise
    // the visible player marker can sit visibly off-center from the lane
    // it's about to fire/collide in. Not in the original.
    if !moving_by_dir && !moving_by_pad && !g.player.dead {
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
        let (kind, lane, z, speed, state) = {
            let en = &g.enemies[i];
            (en.kind, en.lane, en.z, en.speed, en.state)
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
                            });
                        }
                        EnemyType::Lancer => {
                            // plants at the rim as a stationary target — it
                            // must be shot down, it does not auto-clear, so
                            // the level can't complete around it
                            g.enemies[i].state = EnemyState::Planted;
                        }
                        EnemyType::Talon => {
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
    let mut enemy_dead = vec![false; g.enemies.len()];
    let mut hits: Vec<(Point, ColorKind, u32)> = Vec::new();
    for (bi, b) in g.bullets.iter().enumerate() {
        for (ei, en) in g.enemies.iter().enumerate() {
            if bullet_dead[bi] || enemy_dead[ei] {
                continue;
            }
            if b.lane == en.lane && (b.z - en.z).abs() < 0.06 {
                enemy_dead[ei] = true;
                bullet_dead[bi] = true;
                let pts = match en.kind {
                    EnemyType::Talon => 150,
                    EnemyType::Bulwark => 100,
                    EnemyType::Lancer => 50,
                };
                hits.push((tube.lane_mid(en.lane as f32, en.z), en.color, pts));
            }
        }
    }
    for (bi, dead) in bullet_dead.iter().enumerate() {
        if *dead {
            g.bullets[bi].dead = true;
        }
    }
    for (ei, dead) in enemy_dead.iter().enumerate() {
        if *dead {
            g.enemies[ei].dead = true;
        }
    }
    for (pos, color, pts) in hits {
        g.score += pts;
        g.kills_this_level += 1;
        spawn_burst(g, pos, color, 10);
        g.events.push(EngineEvent::Hit);
        g.flash_t = HIT_FLASH_DUR;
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

    // spawn logic
    if g.kills_this_level < g.kills_needed {
        g.spawn_timer -= dt;
        if g.spawn_timer <= 0.0 && g.enemies.len() < 10 {
            spawn_enemy(g);
            g.spawn_timer = g.spawn_interval;
        }
    } else if g.enemies.is_empty() {
        g.state = GameStateName::Trans;
        g.trans_timer = 0.0;
        g.old_tube = g.tube;
        let next_level = g.level + 1;
        let n_shape = SHAPES[((next_level - 1) % SHAPES.len() as u32) as usize];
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
        let mut g = crate::entities::new_game(42);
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
}
