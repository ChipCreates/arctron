// Canvas2D drawing functions. Reads pre-resolved screen-space data straight
// out of the WASM engine (typed-array getters, re-fetched fresh every call —
// see World in wasm.ts) and issues the same draw calls the prototype did.
// No tube/shape projection math lives here at all — see PLAN.md's
// Architecture section for why (Rust exposes final points; the one
// exception is the transition's scaleMul post-scale below, which isn't
// projection math, just a generic point-scale-toward-center animation
// transform that has no Rust-side analog to duplicate).
import type { World } from './wasm';
import { STATE, stateName } from './wasm';
import { toHex } from './colors';

interface RenderViewport {
  w: number;
  h: number;
}

interface Points {
  xs: Float32Array;
  ys: Float32Array;
}

interface RingSet {
  near: Points;
  mid1: Points;
  mid2: Points;
  far: Points;
}

// Matches the [near, mid1, mid2, far] layout all_ring_points() in
// engine/src/lib.rs concatenates its output in, each ring (n+1) points.
function sliceRings(xs: Float32Array, ys: Float32Array, n: number): RingSet {
  const size = n + 1;
  return {
    near: { xs: xs.subarray(0, size), ys: ys.subarray(0, size) },
    mid1: { xs: xs.subarray(size, size * 2), ys: ys.subarray(size, size * 2) },
    mid2: { xs: xs.subarray(size * 2, size * 3), ys: ys.subarray(size * 2, size * 3) },
    far: { xs: xs.subarray(size * 3, size * 4), ys: ys.subarray(size * 3, size * 4) },
  };
}

function drawGlowLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  width: number,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

// Pushes a point outward/inward from the tube's own center by `scaleMul`.
// scaleMul=1 is normal; >1 rushes the wireframe past the screen edges (used
// for the "flying through" level transition). Not projection math — cx/cy
// and the raw points are already fully resolved by Rust.
function scalePoint(x: number, y: number, cx: number, cy: number, scaleMul: number) {
  return { x: cx + (x - cx) * scaleMul, y: cy + (y - cy) * scaleMul };
}

function pathRing(ctx: CanvasRenderingContext2D, ring: Points, cx: number, cy: number, scaleMul: number): void {
  ctx.beginPath();
  for (let i = 0; i < ring.xs.length; i++) {
    const p = scalePoint(ring.xs[i], ring.ys[i], cx, cy, scaleMul);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
}

function drawTubeWireframe(
  ctx: CanvasRenderingContext2D,
  rings: RingSet,
  n: number,
  cx: number,
  cy: number,
  scaleMul: number,
  alpha: number,
): void {
  ctx.save();
  ctx.globalAlpha = alpha;

  // far polygon
  pathRing(ctx, rings.far, cx, cy, scaleMul);
  ctx.strokeStyle = 'rgba(77,252,255,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // mid rings for depth
  for (const ring of [rings.mid1, rings.mid2]) {
    pathRing(ctx, ring, cx, cy, scaleMul);
    ctx.strokeStyle = 'rgba(77,252,255,0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // spokes — near[i] to far[i]; ring arrays are n+1 long (closed polygon,
  // point 0 === point n), so n spokes covers every corner once
  for (let i = 0; i < n; i++) {
    const near = scalePoint(rings.near.xs[i], rings.near.ys[i], cx, cy, scaleMul);
    const far = scalePoint(rings.far.xs[i], rings.far.ys[i], cx, cy, scaleMul);
    drawGlowLine(ctx, near.x, near.y, far.x, far.y, 'rgba(77,252,255,0.55)', 1.4);
  }

  // near rim
  pathRing(ctx, rings.near, cx, cy, scaleMul);
  ctx.strokeStyle = '#4dfcff';
  ctx.shadowColor = '#4dfcff';
  ctx.shadowBlur = 12;
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.restore();
}

function drawEnemy(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  typeCode: number,
  colorHex: string,
  damaged: boolean,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = colorHex;
  ctx.fillStyle = colorHex;
  ctx.shadowColor = colorHex;
  ctx.shadowBlur = 10;
  ctx.lineWidth = 2;
  if (damaged) ctx.globalAlpha = 0.5;
  ctx.beginPath();
  if (typeCode === 0) {
    // talon
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.8, 0);
    ctx.lineTo(0, size);
    ctx.lineTo(-size * 0.8, 0);
    ctx.closePath();
    ctx.stroke();
  } else if (typeCode === 1) {
    // bulwark
    ctx.rect(-size * 0.8, -size * 0.8, size * 1.6, size * 1.6);
    ctx.stroke();
  } else if (typeCode === 2) {
    // lancer
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.7, size * 0.7);
    ctx.lineTo(-size * 0.7, size * 0.7);
    ctx.closePath();
    ctx.stroke();
  } else if (typeCode === 3) {
    // warden — filled hexagon, armored look, distinct from the stroked-only shapes above
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
      const px = Math.cos(a) * size * 0.9;
      const py = Math.sin(a) * size * 0.9;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    // strider — wide X, wider than tall so it reads distinctly from the
    // other (roughly square-bounded) enemy glyphs at a glance
    ctx.moveTo(-size * 1.1, -size * 0.55);
    ctx.lineTo(size * 1.1, size * 0.55);
    ctx.moveTo(size * 1.1, -size * 0.55);
    ctx.lineTo(-size * 1.1, size * 0.55);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPowerUp(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  typeCode: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  if (typeCode === 0) {
    // double fire — concentric cyan circles
    ctx.strokeStyle = '#4dfcff';
    ctx.shadowColor = '#4dfcff';
    ctx.shadowBlur = 10;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.85, 0, Math.PI * 2);
    ctx.stroke();
  } else if (typeCode === 1) {
    // bonus zap — magenta bolt, matches the zap-flash color
    ctx.strokeStyle = '#ff2fd6';
    ctx.fillStyle = '#ff2fd6';
    ctx.shadowColor = '#ff2fd6';
    ctx.shadowBlur = 10;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-size * 0.2, -size);
    ctx.lineTo(size * 0.3, -size * 0.15);
    ctx.lineTo(-size * 0.05, -size * 0.15);
    ctx.lineTo(size * 0.2, size);
    ctx.lineTo(-size * 0.3, size * 0.15);
    ctx.lineTo(size * 0.05, size * 0.15);
    ctx.closePath();
    ctx.fill();
  } else if (typeCode === 2) {
    // shield — amber hexagon outline, matches CORE_INTEGRITY's color theme
    ctx.strokeStyle = '#ffb020';
    ctx.shadowColor = '#ffb020';
    ctx.shadowBlur = 10;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 2;
      const px = Math.cos(a) * size * 0.8;
      const py = Math.sin(a) * size * 0.8;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  } else if (typeCode === 3) {
    // extra life — green plus
    ctx.strokeStyle = '#4dff88';
    ctx.shadowColor = '#4dff88';
    ctx.shadowBlur = 10;
    ctx.lineWidth = 2.5;
    const arm = size * 0.7;
    ctx.beginPath();
    ctx.moveTo(0, -arm);
    ctx.lineTo(0, arm);
    ctx.moveTo(-arm, 0);
    ctx.lineTo(arm, 0);
    ctx.stroke();
  } else {
    // score surge — gold 4-point sparkle
    ctx.strokeStyle = '#ffd700';
    ctx.fillStyle = '#ffd700';
    ctx.shadowColor = '#ffd700';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (Math.PI / 2) * i;
      const outerX = Math.cos(a) * size;
      const outerY = Math.sin(a) * size;
      const innerA = a + Math.PI / 4;
      const innerX = Math.cos(innerA) * size * 0.35;
      const innerY = Math.sin(innerA) * size * 0.35;
      if (i === 0) ctx.moveTo(outerX, outerY);
      else ctx.lineTo(outerX, outerY);
      ctx.lineTo(innerX, innerY);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// Must match engine/src/game.rs's POWER_UP_FLASH_DUR, same convention as
// HIT_FLASH_DUR below.
const POWER_UP_FLASH_DUR = 0.5;

// On-player pickup flourish, distinct per power-up kind (matches lib.rs's
// power_up_type_code() mapping: 0 = DoubleFire, 1 = BonusZap, 2 = Shield,
// 3 = ExtraLife, 4 = ScoreSurge). `progress` runs 1 -> 0 as the effect fades
// (power_up_flash_t / POWER_UP_FLASH_DUR).
function drawPowerUpFlash(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  kind: number,
  progress: number,
): void {
  const age = 1 - progress; // 0 (just collected) -> 1 (fully faded)
  ctx.save();
  if (kind === 0) {
    // Double Fire: two expanding cyan rings, offset in age, echoing "double".
    ctx.strokeStyle = '#4dfcff';
    ctx.shadowColor = '#4dfcff';
    ctx.shadowBlur = 12;
    ctx.lineWidth = 2;
    for (let i = 0; i < 2; i++) {
      const ringAge = Math.min(1, age + i * 0.25);
      const radius = 8 + ringAge * 26;
      ctx.globalAlpha = progress * (1 - ringAge) * 0.9;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (kind === 1) {
    // Bonus Zap: a single magenta burst ring, matching the zap flash color.
    ctx.strokeStyle = '#ff2fd6';
    ctx.shadowColor = '#ff2fd6';
    ctx.shadowBlur = 14;
    ctx.lineWidth = 2.5;
    const radius = 6 + age * 30;
    ctx.globalAlpha = progress * (1 - age);
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();
  } else if (kind === 2) {
    // Shield: an expanding amber hexagon outline (echoes CORE_INTEGRITY's
    // shield-icon color) fading as it grows.
    ctx.strokeStyle = '#ffb020';
    ctx.shadowColor = '#ffb020';
    ctx.shadowBlur = 14;
    ctx.lineWidth = 2.5;
    const radius = 10 + age * 28;
    ctx.globalAlpha = progress * (1 - age);
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 2;
      const px = cx + Math.cos(a) * radius;
      const py = cy + Math.sin(a) * radius;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  } else if (kind === 3) {
    // Extra Life: a green plus-cross burst expanding outward from center.
    ctx.strokeStyle = '#4dff88';
    ctx.shadowColor = '#4dff88';
    ctx.shadowBlur = 14;
    ctx.lineWidth = 3;
    const arm = 10 + age * 24;
    ctx.globalAlpha = progress * (1 - age);
    ctx.beginPath();
    ctx.moveTo(cx, cy - arm);
    ctx.lineTo(cx, cy + arm);
    ctx.moveTo(cx - arm, cy);
    ctx.lineTo(cx + arm, cy);
    ctx.stroke();
  } else {
    // Score Surge: small gold sparkles radiating outward, slowly rotating.
    ctx.strokeStyle = '#ffd700';
    ctx.fillStyle = '#ffd700';
    ctx.shadowColor = '#ffd700';
    ctx.shadowBlur = 10;
    const count = 5;
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + age * 1.5;
      const dist = 8 + age * 26;
      const sx = cx + Math.cos(a) * dist;
      const sy = cy + Math.sin(a) * dist;
      ctx.globalAlpha = progress * (1 - age);
      ctx.beginPath();
      ctx.arc(sx, sy, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawPlayer(
  ctx: CanvasRenderingContext2D,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  outX: number,
  outY: number,
): void {
  const mx = (ax + bx) / 2, my = (ay + by) / 2;
  const dx = bx - ax, dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  // Matches lib.rs's TIP_DEPTH_RATIO (0.12) at the same 3:1 tip:notch ratio
  // the original vortex.html used (12px tip / 4px notch) — scaled by the
  // lane's actual base width (len) instead of a flat pixel constant, so the
  // marker stays proportionate across tube shapes whose lane width varies
  // with angle (Box/Diamond/Star/Spike/etc.), not just Circle.
  const notchDepth = len * 0.04;

  ctx.save();
  ctx.strokeStyle = '#fff';
  ctx.fillStyle = '#4dfcff';
  ctx.shadowColor = '#4dfcff';
  ctx.shadowBlur = 14;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(outX, outY);
  ctx.lineTo(bx, by);
  ctx.lineTo(mx - nx * notchDepth, my - ny * notchDepth);
  ctx.closePath();
  ctx.stroke();
  ctx.globalAlpha = 0.25;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.restore();
}

// Level-transition "fly through the tube" animation.
// Phase 1 (0 -> 0.5): the just-cleared level's tube rushes outward past the
// screen edges, with fading trailing echoes for a tunnel-streak feel — as if
// the camera is flying forward through it.
// Phase 2 (0.5 -> 1): a white warp-flash marks arrival, then the next
// level's (possibly differently-shaped/segmented) tube shrinks in from an
// oversized start down to its resting size.
function drawTransition(world: World, ctx: CanvasRenderingContext2D, viewport: RenderViewport): void {
  const flyT = Math.min(1, world.trans_timer() / world.trans_dur());
  const cx = world.cx();
  const cy = world.cy();

  if (flyT < 0.5) {
    const n = world.old_tube_n();
    const rings = sliceRings(world.old_tube_ring_xs(), world.old_tube_ring_ys(), n);
    const t1 = flyT / 0.5;
    const zoom = 1 + t1 * t1 * 16;
    for (let k = 3; k >= 0; k--) {
      const echoScale = zoom * (1 - k * 0.16);
      if (echoScale <= 0.05) continue;
      const echoAlpha = Math.max(0, 1 - t1 * 0.85) * (1 - k * 0.22);
      drawTubeWireframe(ctx, rings, n, cx, cy, echoScale, echoAlpha * 0.7);
    }
    if (world.player_visible()) {
      drawPlayer(
        ctx,
        world.player_ax(),
        world.player_ay(),
        world.player_bx(),
        world.player_by(),
        world.player_out_x(),
        world.player_out_y(),
      );
    }
  } else {
    const n = world.next_tube_n();
    const rings = sliceRings(world.next_tube_ring_xs(), world.next_tube_ring_ys(), n);
    const t2 = (flyT - 0.5) / 0.5;
    const introScale = 1 + (1 - t2) * 2.4;
    drawTubeWireframe(ctx, rings, n, cx, cy, introScale, Math.min(1, t2 * 1.7));
    if (world.player_visible()) {
      drawPlayer(
        ctx,
        world.next_tube_player_ax(),
        world.next_tube_player_ay(),
        world.next_tube_player_bx(),
        world.next_tube_player_by(),
        world.next_tube_player_out_x(),
        world.next_tube_player_out_y(),
      );
    }
    if (t2 < 0.14) {
      ctx.save();
      ctx.globalAlpha = 1 - t2 / 0.14;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, viewport.w, viewport.h);
      ctx.restore();
    }
  }

  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.shadowColor = '#4dfcff';
  ctx.shadowBlur = 16;
  ctx.font = 'bold ' + Math.round(Math.min(viewport.w, viewport.h) * 0.09) + 'px monospace';
  ctx.globalAlpha = Math.sin(flyT * Math.PI);
  ctx.fillText('LEVEL ' + (world.level() + 1), viewport.w / 2, viewport.h / 2);
  ctx.restore();
}

export function render(world: World, ctx: CanvasRenderingContext2D, viewport: RenderViewport): void {
  ctx.clearRect(0, 0, viewport.w, viewport.h);

  // background
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, viewport.w, viewport.h);
  const starXs = world.star_xs();
  const starYs = world.star_ys();
  const starRs = world.star_rs();
  const starAs = world.star_as();
  for (let i = 0; i < starXs.length; i++) {
    ctx.globalAlpha = starAs[i];
    ctx.fillStyle = '#8fd8ff';
    ctx.fillRect(starXs[i], starYs[i], starRs[i], starRs[i]);
  }
  ctx.globalAlpha = 1;

  const state = stateName(world.state());
  const n = world.tube_n();
  if (state === STATE.START || n === 0) return;

  let shakeX = 0, shakeY = 0;
  const shakeT = world.shake_t();
  if (shakeT > 0) {
    shakeX = (Math.random() - 0.5) * 10 * shakeT;
    shakeY = (Math.random() - 0.5) * 10 * shakeT;
  }
  ctx.save();
  ctx.translate(shakeX, shakeY);

  if (state === STATE.TRANS) {
    drawTransition(world, ctx, viewport);
    ctx.restore();
    return;
  }

  const cx = world.cx();
  const cy = world.cy();
  const rings = sliceRings(world.tube_ring_xs(), world.tube_ring_ys(), n);
  drawTubeWireframe(ctx, rings, n, cx, cy, 1, 1);

  // spikes
  const spX1 = world.spike_x1s(), spY1 = world.spike_y1s();
  const spX2 = world.spike_x2s(), spY2 = world.spike_y2s();
  for (let i = 0; i < spX1.length; i++) {
    drawGlowLine(ctx, spX1[i], spY1[i], spX2[i], spY2[i], '#ffb020', 3);
  }

  // enemies
  const enX = world.enemy_xs(), enY = world.enemy_ys(), enSize = world.enemy_sizes();
  const enType = world.enemy_types(), enColor = world.enemy_colors(), enHp = world.enemy_hp();
  for (let i = 0; i < enX.length; i++) {
    const damaged = enType[i] === 3 && enHp[i] < 2;
    drawEnemy(ctx, enX[i], enY[i], enSize[i], enType[i], toHex(enColor[i]), damaged);
  }

  // power-ups
  const puX = world.power_up_xs(), puY = world.power_up_ys();
  const puSize = world.power_up_sizes(), puType = world.power_up_types();
  for (let i = 0; i < puX.length; i++) {
    drawPowerUp(ctx, puX[i], puY[i], puSize[i], puType[i]);
  }

  // bullets
  const bX1 = world.bullet_x1s(), bY1 = world.bullet_y1s();
  const bX2 = world.bullet_x2s(), bY2 = world.bullet_y2s();
  for (let i = 0; i < bX1.length; i++) {
    drawGlowLine(ctx, bX1[i], bY1[i], bX2[i], bY2[i], '#ffffff', 3);
  }

  // particles
  const pX = world.particle_xs(), pY = world.particle_ys();
  const pAge = world.particle_ages(), pLife = world.particle_lifes(), pColor = world.particle_colors();
  for (let i = 0; i < pX.length; i++) {
    const colorHex = toHex(pColor[i]);
    ctx.globalAlpha = Math.max(0, 1 - pAge[i] / pLife[i]);
    ctx.fillStyle = colorHex;
    ctx.shadowColor = colorHex;
    ctx.shadowBlur = 6;
    ctx.fillRect(pX[i] - 1.5, pY[i] - 1.5, 3, 3);
  }
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;

  // player
  if (world.player_visible()) {
    drawPlayer(
      ctx,
      world.player_ax(),
      world.player_ay(),
      world.player_bx(),
      world.player_by(),
      world.player_out_x(),
      world.player_out_y(),
    );

    const powerUpFlashT = world.power_up_flash_t();
    if (powerUpFlashT > 0) {
      const mx = (world.player_ax() + world.player_bx()) / 2;
      const my = (world.player_ay() + world.player_by()) / 2;
      drawPowerUpFlash(ctx, mx, my, world.power_up_flash_kind(), powerUpFlashT / POWER_UP_FLASH_DUR);
    }
  }

  // zap flash
  const zapFlashT = world.zap_flash_t();
  if (zapFlashT > 0) {
    ctx.fillStyle = 'rgba(255,47,214,' + ((zapFlashT / 0.35) * 0.35) + ')';
    ctx.fillRect(0, 0, viewport.w, viewport.h);
  }

  // hit-stop flash (Phase 5) — HIT_FLASH_DUR must match engine/src/game.rs's
  // constant of the same name for the fade-out to look right.
  const HIT_FLASH_DUR = 0.08;
  const flashT = world.flash_t();
  if (flashT > 0) {
    ctx.fillStyle = 'rgba(255,255,255,' + ((flashT / HIT_FLASH_DUR) * 0.5) + ')';
    ctx.fillRect(0, 0, viewport.w, viewport.h);
  }

  ctx.restore();
}
