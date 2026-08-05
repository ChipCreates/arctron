// Tube geometry: the ring the player stands on and enemies climb out of.
// Ported from vortex.html (shapeMul, shapeExtent, availablePlayArea, Tube).

export type Shape = 'circle' | 'box' | 'star' | 'diamond' | 'spike';

export const SHAPES: Shape[] = ['circle', 'box', 'star', 'diamond', 'spike'];

export interface Point {
  x: number;
  y: number;
}

// Screen dimensions and input mode the tube's layout depends on. The original
// prototype read these off `window`/touch-detection globals directly inside
// layout(); here they're passed in explicitly so the engine stays DOM-free
// and testable without a browser.
export interface Viewport {
  w: number;
  h: number;
  isTouch: boolean;
}

export function shapeMul(shape: Shape, angle: number): number {
  switch (shape) {
    case 'box': {
      const c = Math.cos(angle), s = Math.sin(angle);
      return 1 / Math.max(Math.abs(c), Math.abs(s));
    }
    case 'star':
      return 1 + 0.35 * Math.cos(angle * 4);
    case 'diamond': {
      const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
      return 1 / (c + s);
    }
    case 'spike':
      return 1 + 0.22 * Math.cos(angle * 3);
    default:
      return 1; // circle
  }
}

// How far (as a multiple of "radius 1") each shape's outline actually
// reaches along the x and y axes. Some shapes (star, spike) bulge well past
// their nominal radius at certain angles — without accounting for that,
// those shapes get clipped by the screen edges. Computed once per shape and
// cached.
const SHAPE_EXTENT_CACHE: Partial<Record<Shape, { mx: number; my: number }>> = {};

export function shapeExtent(shape: Shape): { mx: number; my: number } {
  const cached = SHAPE_EXTENT_CACHE[shape];
  if (cached) return cached;
  let mx = 0, my = 0;
  const steps = 240;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const m = shapeMul(shape, a);
    mx = Math.max(mx, Math.abs(Math.cos(a)) * m);
    my = Math.max(my, Math.abs(Math.sin(a)) * m);
  }
  const result = { mx, my };
  SHAPE_EXTENT_CACHE[shape] = result;
  return result;
}

// The screen space actually free for the tube, after leaving room for the
// HUD strip up top and whichever touch controls are on screen.
export function availablePlayArea(viewport: Viewport): { w: number; h: number } {
  const { w: W, h: H, isTouch } = viewport;
  const portrait = H >= W;
  const topMargin = 58;
  const bottomMargin = isTouch ? (portrait ? Math.max(150, H * 0.30) : 60) : 34;
  const sideMargin = isTouch && !portrait ? Math.max(120, W * 0.15) : Math.max(14, Math.min(W, H) * 0.035);
  return {
    w: Math.max(120, W - sideMargin * 2),
    h: Math.max(120, H - topMargin - bottomMargin),
  };
}

export class Tube {
  n: number;
  shape: Shape;
  farIsPoint: boolean;
  cx = 0;
  cy = 0;
  // near/far radii are tracked per-axis so the tube can stretch to fit
  // whichever dimension (width in landscape, height in portrait) has more
  // space, instead of always being capped by the smaller one.
  rNearX = 0;
  rNearY = 0;
  rFarX = 0;
  rFarY = 0;

  constructor(n: number, shape: Shape, farIsPoint: boolean) {
    this.n = n;
    this.shape = shape;
    this.farIsPoint = farIsPoint;
  }

  layout(viewport: Viewport): void {
    this.cx = viewport.w / 2;
    this.cy = viewport.h / 2;
    const avail = availablePlayArea(viewport);
    const ext = shapeExtent(this.shape);
    const rByW = (avail.w / 2) / ext.mx;
    const rByH = (avail.h / 2) / ext.my;
    // clamp how far the two axes can diverge so extreme aspect ratios (very
    // tall/narrow phones) don't stretch a shape into something
    // unrecognizable — some stretch is the point, too much looks broken.
    const base = Math.min(rByW, rByH);
    const maxStretch = 1.55;
    this.rNearX = Math.min(rByW, base * maxStretch) * 0.94;
    this.rNearY = Math.min(rByH, base * maxStretch) * 0.94;
    this.rFarX = this.farIsPoint ? 0 : this.rNearX * 0.13;
    this.rFarY = this.farIsPoint ? 0 : this.rNearY * 0.13;
  }

  cornerAngle(i: number): number {
    return (i / this.n) * Math.PI * 2 - Math.PI / 2;
  }

  // corner point at lane-boundary i, depth z in [0,1] (0=near/rim, 1=far/center)
  corner(i: number, z: number): Point {
    const a = this.cornerAngle(i);
    const mul = shapeMul(this.shape, a);
    const rx = (this.rNearX * mul) * (1 - z) + (this.rFarX * mul) * z;
    const ry = (this.rNearY * mul) * (1 - z) + (this.rFarY * mul) * z;
    return { x: this.cx + Math.cos(a) * rx, y: this.cy + Math.sin(a) * ry };
  }

  // center point of lane i at depth z
  laneMid(i: number, z: number): Point & { a: number } {
    const a = this.cornerAngle(i) + (Math.PI / this.n);
    const mul = shapeMul(this.shape, a);
    const rx = (this.rNearX * mul) * (1 - z) + (this.rFarX * mul) * z;
    const ry = (this.rNearY * mul) * (1 - z) + (this.rFarY * mul) * z;
    return { x: this.cx + Math.cos(a) * rx, y: this.cy + Math.sin(a) * ry, a };
  }

  wrap(i: number): number {
    return ((i % this.n) + this.n) % this.n;
  }
}
