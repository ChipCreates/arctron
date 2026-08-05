// Canvas2D drawing functions. Ported verbatim from vortex.html's render
// section (drawGlowLine, drawTubeWireframe, drawEnemy, drawPlayer,
// drawTransition, render). Unlike tube/entities/game, this module does touch
// the canvas — but only through the CanvasRenderingContext2D and viewport
// passed in by the caller (GameCanvas.tsx), never by reading `window`/DOM
// itself.
import type { Tube, Viewport } from './tube';
import { STATE, type Enemy, type GameState, type Player } from './entities';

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

// A point on `tube`, pushed outward/inward from the tube's own center by
// `scaleMul`. scaleMul=1 is normal; >1 rushes the wireframe past the screen
// edges (used for the "flying through" level transition).
function scaledCorner(tube: Tube, i: number, z: number, scaleMul: number) {
  const p = tube.corner(i, z);
  return { x: tube.cx + (p.x - tube.cx) * scaleMul, y: tube.cy + (p.y - tube.cy) * scaleMul };
}

function drawTubeWireframe(ctx: CanvasRenderingContext2D, tube: Tube, scaleMul: number, alpha: number): void {
  ctx.save();
  ctx.globalAlpha = alpha;

  // far polygon
  ctx.beginPath();
  for (let i = 0; i <= tube.n; i++) {
    const p = scaledCorner(tube, i, 1, scaleMul);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.strokeStyle = 'rgba(77,252,255,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // mid rings for depth
  for (const zr of [0.33, 0.66]) {
    ctx.beginPath();
    for (let i = 0; i <= tube.n; i++) {
      const p = scaledCorner(tube, i, zr, scaleMul);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = 'rgba(77,252,255,0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // spokes
  for (let i = 0; i < tube.n; i++) {
    const near = scaledCorner(tube, i, 0, scaleMul);
    const far = scaledCorner(tube, i, 1, scaleMul);
    drawGlowLine(ctx, near.x, near.y, far.x, far.y, 'rgba(77,252,255,0.55)', 1.4);
  }

  // near rim
  ctx.beginPath();
  for (let i = 0; i <= tube.n; i++) {
    const p = scaledCorner(tube, i, 0, scaleMul);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.strokeStyle = '#4dfcff';
  ctx.shadowColor = '#4dfcff';
  ctx.shadowBlur = 12;
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.restore();
}

function drawEnemy(ctx: CanvasRenderingContext2D, pos: { x: number; y: number }, en: Enemy): void {
  const s = 12 + (1 - en.z) * 10;
  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.strokeStyle = en.color;
  ctx.fillStyle = en.color;
  ctx.shadowColor = en.color;
  ctx.shadowBlur = 10;
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (en.type === 'talon') {
    ctx.moveTo(0, -s);
    ctx.lineTo(s * 0.8, 0);
    ctx.lineTo(0, s);
    ctx.lineTo(-s * 0.8, 0);
    ctx.closePath();
    ctx.stroke();
  } else if (en.type === 'bulwark') {
    ctx.rect(-s * 0.8, -s * 0.8, s * 1.6, s * 1.6);
    ctx.stroke();
  } else {
    // lancer
    ctx.moveTo(0, -s);
    ctx.lineTo(s * 0.7, s * 0.7);
    ctx.lineTo(-s * 0.7, s * 0.7);
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

function drawPlayer(ctx: CanvasRenderingContext2D, tube: Tube, player: Player): void {
  const pos = player.fLane;
  const a = tube.corner(pos, 0);
  const b = tube.corner(pos + 1, 0);
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len; // outward normal (roughly)
  const outX = mx + nx * 12, outY = my + ny * 12;

  const flicker = player.invuln > 0 ? Math.sin(player.invuln * 30) > 0 : true;
  if (!flicker) return;

  ctx.save();
  ctx.strokeStyle = '#fff';
  ctx.fillStyle = '#4dfcff';
  ctx.shadowColor = '#4dfcff';
  ctx.shadowBlur = 14;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(outX, outY);
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(mx - nx * 4, my - ny * 4);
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
function drawTransition(ctx: CanvasRenderingContext2D, g: GameState, viewport: Viewport): void {
  const oldTube = g.oldTube!;
  const nextTube = g.nextTube!;
  const flyT = Math.min(1, g.transTimer / g.transDur);
  oldTube.layout(viewport);
  nextTube.layout(viewport);

  if (flyT < 0.5) {
    const t1 = flyT / 0.5;
    const zoom = 1 + t1 * t1 * 16;
    for (let k = 3; k >= 0; k--) {
      const echoScale = zoom * (1 - k * 0.16);
      if (echoScale <= 0.05) continue;
      const echoAlpha = Math.max(0, 1 - t1 * 0.85) * (1 - k * 0.22);
      drawTubeWireframe(ctx, oldTube, echoScale, echoAlpha * 0.7);
    }
    if (!g.player.dead) drawPlayer(ctx, oldTube, g.player);
  } else {
    const t2 = (flyT - 0.5) / 0.5;
    const introScale = 1 + (1 - t2) * 2.4;
    drawTubeWireframe(ctx, nextTube, introScale, Math.min(1, t2 * 1.7));
    if (!g.player.dead) drawPlayer(ctx, nextTube, g.player);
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
  ctx.fillText('LEVEL ' + (g.level + 1), viewport.w / 2, viewport.h / 2);
  ctx.restore();
}

export function render(ctx: CanvasRenderingContext2D, g: GameState, viewport: Viewport): void {
  ctx.clearRect(0, 0, viewport.w, viewport.h);

  // background
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, viewport.w, viewport.h);
  for (const s of g.stars) {
    ctx.globalAlpha = s.a;
    ctx.fillStyle = '#8fd8ff';
    ctx.fillRect(s.x, s.y, s.r, s.r);
  }
  ctx.globalAlpha = 1;

  if (g.state === STATE.START || !g.tube) return;

  let shakeX = 0, shakeY = 0;
  if (g.shakeT > 0) {
    shakeX = (Math.random() - 0.5) * 10 * g.shakeT;
    shakeY = (Math.random() - 0.5) * 10 * g.shakeT;
  }
  ctx.save();
  ctx.translate(shakeX, shakeY);

  if (g.state === STATE.TRANS) {
    drawTransition(ctx, g, viewport);
    ctx.restore();
    return;
  }

  const tube = g.tube;
  drawTubeWireframe(ctx, tube, 1, 1);

  // spikes
  for (let i = 0; i < tube.n; i++) {
    const sp = g.spikes[i];
    if (!sp) continue;
    const a = tube.laneMid(i, 1);
    const b = tube.laneMid(i, sp.tipZ);
    drawGlowLine(ctx, a.x, a.y, b.x, b.y, '#ffb020', 3);
  }

  // enemies
  for (const en of g.enemies) {
    const pos = tube.laneMid(en.lane, en.z);
    drawEnemy(ctx, pos, en);
  }

  // bullets
  for (const b of g.bullets) {
    const p1 = tube.laneMid(b.lane, Math.max(0, b.z - 0.03));
    const p2 = tube.laneMid(b.lane, b.z);
    drawGlowLine(ctx, p1.x, p1.y, p2.x, p2.y, '#ffffff', 3);
  }

  // particles
  for (const p of g.particles) {
    ctx.globalAlpha = Math.max(0, 1 - p.age / p.life);
    ctx.fillStyle = p.color;
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 6;
    ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
  }
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;

  // player
  if (!g.player.dead) {
    drawPlayer(ctx, tube, g.player);
  }

  // zap flash
  if (g.zapFlashT > 0) {
    ctx.fillStyle = 'rgba(255,47,214,' + ((g.zapFlashT / 0.35) * 0.35) + ')';
    ctx.fillRect(0, 0, viewport.w, viewport.h);
  }

  ctx.restore();
}
