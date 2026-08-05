// Game state machine and the per-frame update loop. Ported from vortex.html's
// update(), tryFire(), doZap(), spawnBurst(), killPlayer().
//
// The 7 behaviors from PLAN.md Phase 1 that must be preserved exactly are
// called out inline at the point they're implemented, below.
import { SHAPES, Tube, type Point, type Viewport } from './tube';
import {
  STATE,
  newGame,
  initStars,
  setupLevel,
  spawnEnemy,
  type GameState,
} from './entities';

// Sampled once per frame by the caller from whichever input sources are
// active (keyboard here in Phase 1; swipe/mouse/gamepad feed the same shape
// starting Phase 3). The engine never reads keyboard/pointer globals itself.
export interface EngineInput {
  dir: -1 | 0 | 1;
  firing: boolean;
  zapQueued: boolean;
}

export function startGame(viewport: Viewport): GameState {
  const g = newGame();
  initStars(g, viewport);
  setupLevel(g, viewport, 12);
  g.state = STATE.PLAY;
  return g;
}

function tryFire(g: GameState): void {
  if (g.player.dead) return;
  if (g.bullets.length >= 4) return; // limit like the original
  g.bullets.push({ lane: g.player.lane, z: 0.02, speed: 2.6 });
  g.events.push('fire');
}

function tryFireThrottled(g: GameState, dt: number): void {
  g.fireAccum -= dt;
  if (g.fireAccum <= 0) {
    tryFire(g);
    g.fireAccum = 0.14;
  }
}

function spawnBurst(g: GameState, pos: Point, color: string, n: number): void {
  for (let i = 0; i < n; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 60 + Math.random() * 160;
    g.particles.push({
      x: pos.x,
      y: pos.y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      life: 0.4 + Math.random() * 0.4,
      age: 0,
      color,
    });
  }
}

function doZap(g: GameState, tube: Tube): void {
  if (g.zaps <= 0 || g.player.dead) return;
  g.zaps--;
  g.events.push('zap');
  g.zapFlashT = 0.35;
  for (const en of g.enemies) {
    spawnBurst(g, tube.laneMid(en.lane, en.z), en.color || '#fff', 10);
    g.score += 20;
    g.killsThisLevel++;
  }
  g.enemies = [];
  for (let i = 0; i < g.spikes.length; i++) {
    const sp = g.spikes[i];
    if (sp) sp.tipZ = Math.min(1, sp.tipZ + 0.5);
    if (sp && sp.tipZ >= 0.98) g.spikes[i] = null;
  }
}

function killPlayer(g: GameState, tube: Tube): void {
  if (g.player.invuln > 0 || g.player.dead) return;
  g.player.dead = true;
  g.lives--;
  g.shakeT = 0.4;
  g.events.push('death');
  spawnBurst(g, tube.laneMid(g.player.lane, 0), '#4dfcff', 22);
  // replaces the prototype's `setTimeout(..., 900)` — ticked in update()
  // below instead, so the engine has no real timers of its own.
  g.respawnTimer = 0.9;
}

export function update(g: GameState, dt: number, input: EngineInput, viewport: Viewport): void {
  // mirrors the prototype's per-frame `if (game.tube) game.tube.layout();`
  // in its outer rAF loop, which runs before update() every frame so the
  // tube tracks live resize/orientation change.
  if (g.tube) g.tube.layout(viewport);
  g.time += dt;

  if (g.state === STATE.TRANS) {
    g.transTimer += dt;
    if (g.transTimer >= g.transDur) {
      g.state = STATE.PLAY;
      g.level++;
      setupLevel(g, viewport, 12 + (g.level % 4));
    }
    return;
  }
  if (g.state !== STATE.PLAY) return;

  // shake / flash / invuln decay
  if (g.shakeT > 0) g.shakeT = Math.max(0, g.shakeT - dt);
  if (g.flashT > 0) g.flashT = Math.max(0, g.flashT - dt);
  if (g.zapFlashT > 0) g.zapFlashT = Math.max(0, g.zapFlashT - dt);
  if (g.player.invuln > 0) g.player.invuln = Math.max(0, g.player.invuln - dt);

  // respawn timer — replaces the prototype's setTimeout in killPlayer(); the
  // state stays PLAY for its whole duration in the original too, so ticking
  // it only in this PLAY-gated block is equivalent.
  if (g.respawnTimer > 0) {
    g.respawnTimer = Math.max(0, g.respawnTimer - dt);
    if (g.respawnTimer <= 0) {
      if (g.lives < 0) {
        g.state = STATE.OVER;
      } else {
        g.player.dead = false;
        g.player.invuln = 1.6;
        g.player.lane = 0;
        g.player.fLane = 0;
      }
    }
  }

  const tube = g.tube;
  if (!tube) return;

  // input: movement — continuous fLane driven by keyboard here; swipe/mouse
  // drive the same field directly via rotateByPixels, added in Phase 3.
  const mvSpeed = 9; // lanes / sec
  if (input.dir !== 0 && !g.player.dead) {
    const n = tube.n;
    g.player.fLane += input.dir * mvSpeed * dt;
    g.player.fLane = ((g.player.fLane % n) + n) % n;
    g.player.lane = tube.wrap(Math.round(g.player.fLane));
  }
  if (input.firing) tryFireThrottled(g, dt);
  if (input.zapQueued) doZap(g, tube);

  // bullets
  for (const b of g.bullets) b.z += b.speed * dt;

  // enemies
  for (const en of g.enemies) {
    if (en.state === 'climb') {
      en.z -= en.speed * dt;
      if (en.type === 'lancer') {
        const sp = g.spikes[en.lane] ?? (g.spikes[en.lane] = { tipZ: 1 });
        sp.tipZ = Math.min(sp.tipZ, Math.max(en.z, 0));
      }
      if (en.z <= 0) {
        en.z = 0;
        if (en.type === 'bulwark') {
          // transforms into two talons — it wasn't actually destroyed by the
          // player, so no score/kill credit for merely reaching the rim
          en.dead = true;
          spawnBurst(g, tube.laneMid(en.lane, 0), en.color, 12);
          const l1 = tube.wrap(en.lane - 1), l2 = tube.wrap(en.lane + 1);
          g.enemies.push({ type: 'talon', lane: l1, z: 0, speed: 0, state: 'rim', flipTimer: 0.3, color: '#ff2fd6' });
          g.enemies.push({ type: 'talon', lane: l2, z: 0, speed: 0, state: 'rim', flipTimer: 0.3, color: '#ff2fd6' });
        } else if (en.type === 'lancer') {
          // plants at the rim as a stationary target — it must be shot down,
          // it does not auto-clear, so the level can't complete around it
          en.state = 'planted';
        } else {
          en.state = 'rim';
          en.flipTimer = 0.35;
        }
      }
    } else if (en.state === 'rim') {
      en.flipTimer -= dt;
      if (en.lane === g.player.lane) killPlayer(g, tube);
      if (en.flipTimer <= 0) {
        en.flipTimer = 0.32;
        const diff = tube.n;
        let d = g.player.lane - en.lane;
        // shortest direction around the ring
        d = ((d % diff) + diff) % diff;
        const dir2 = d === 0 ? 0 : d <= diff / 2 ? 1 : -1;
        if (dir2 !== 0) en.lane = tube.wrap(en.lane + dir2);
        if (en.lane === g.player.lane) killPlayer(g, tube);
      }
    }
    // 'planted' lancers are stationary and don't hunt the player — they just
    // sit at the rim as a target until shot down.
  }
  g.enemies = g.enemies.filter((e) => !e.dead);

  // bullet vs enemy — checked *before* bullet vs spike, so a kill shot on a
  // planted lancer (which sits exactly at the tip of its own spike) lands on
  // the enemy instead of being eaten by the spike collision below.
  for (const b of g.bullets) {
    for (const en of g.enemies) {
      if (b.dead || en.dead) continue;
      if (b.lane === en.lane && Math.abs(b.z - en.z) < 0.06) {
        en.dead = true;
        b.dead = true;
        const pts = en.type === 'talon' ? 150 : en.type === 'bulwark' ? 100 : 50;
        g.score += pts;
        g.killsThisLevel++;
        spawnBurst(g, tube.laneMid(en.lane, en.z), en.color, 10);
        g.events.push('hit');
      }
    }
  }
  g.bullets = g.bullets.filter((b) => !b.dead);
  g.enemies = g.enemies.filter((e) => !e.dead);

  // bullet vs spike — only bullets that survived the enemy check above
  for (const b of g.bullets) {
    const sp = g.spikes[b.lane];
    if (sp && b.z >= sp.tipZ) {
      b.dead = true;
      sp.tipZ = Math.min(1, sp.tipZ + 0.22);
      if (sp.tipZ >= 0.97) g.spikes[b.lane] = null;
      g.score += 5;
      spawnBurst(g, tube.laneMid(b.lane, sp.tipZ), '#ffb020', 4);
    }
  }
  g.bullets = g.bullets.filter((b) => !b.dead && b.z < 1.05);

  // spawn logic
  if (g.killsThisLevel < g.killsNeeded) {
    g.spawnTimer -= dt;
    if (g.spawnTimer <= 0 && g.enemies.length < 10) {
      spawnEnemy(g);
      g.spawnTimer = g.spawnInterval;
    }
  } else if (g.enemies.length === 0) {
    g.state = STATE.TRANS;
    g.transTimer = 0;
    g.oldTube = g.tube;
    const nextLevel = g.level + 1;
    const nShape = SHAPES[(nextLevel - 1) % SHAPES.length];
    const nFarPoint = nShape === 'spike' || nextLevel % 4 === 0;
    const nSeg = 12 + (nextLevel % 4);
    g.nextTube = new Tube(nSeg, nShape, nFarPoint);
    g.nextTube.layout(viewport);
    g.events.push('level');
  }

  // particles
  for (const p of g.particles) {
    p.age += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.94;
    p.vy *= 0.94;
  }
  g.particles = g.particles.filter((p) => p.age < p.life);
}
