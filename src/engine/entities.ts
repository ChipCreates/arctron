// Entity shapes and game-state construction. Ported from vortex.html's
// newGame(), initStars(), setupLevel(), spawnEnemy().
import { SHAPES, Tube, type Viewport } from './tube';

export const STATE = {
  START: 'start',
  PLAY: 'play',
  TRANS: 'trans',
  OVER: 'over',
} as const;
export type GameStateName = (typeof STATE)[keyof typeof STATE];

// Talon/Bulwark/Lancer — the prototype's internal type string was 'chevron'
// for what displays as "Talon"; renamed here so the id matches the name.
export type EnemyType = 'talon' | 'bulwark' | 'lancer';
export type EnemyState = 'climb' | 'rim' | 'planted';

export interface Player {
  lane: number;
  fLane: number;
  invuln: number;
  dead: boolean;
}

export interface Enemy {
  type: EnemyType;
  lane: number;
  z: number;
  speed: number;
  state: EnemyState;
  flipTimer: number;
  color: string;
  dead?: boolean;
}

export interface Bullet {
  lane: number;
  z: number;
  speed: number;
  dead?: boolean;
}

export interface Spike {
  tipZ: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  age: number;
  color: string;
}

export interface Star {
  x: number;
  y: number;
  r: number;
  a: number;
}

// Fired by update() in place of the prototype's direct sfx.*() calls, so the
// engine stays audio/DOM-free — a caller (Phase 4's audio module) drains
// this queue each frame and plays the corresponding sound.
export type EngineEvent = 'fire' | 'hit' | 'spawn' | 'death' | 'zap' | 'level';

export interface GameState {
  state: GameStateName;
  score: number;
  lives: number;
  level: number;
  zaps: number;
  tube: Tube | null;
  player: Player;
  bullets: Bullet[];
  enemies: Enemy[];
  spikes: (Spike | null)[];
  particles: Particle[];
  stars: Star[];
  spawnTimer: number;
  spawnInterval: number;
  killsThisLevel: number;
  killsNeeded: number;
  transTimer: number;
  transDur: number;
  shakeT: number;
  flashT: number;
  zapFlashT: number;
  time: number;
  // Not present as GameState fields in the prototype — there they were a
  // setTimeout closure (respawn) and a module-level closure variable
  // (fireAccum). Both become ticked/stored state here since the engine has
  // no setTimeout/module-globals of its own (see PLAN.md Phase 1, Task 1.4.7).
  respawnTimer: number;
  fireAccum: number;
  oldTube: Tube | null;
  nextTube: Tube | null;
  events: EngineEvent[];
}

export function newGame(): GameState {
  return {
    state: STATE.START,
    score: 0,
    lives: 3,
    level: 1,
    zaps: 2,
    tube: null,
    player: { lane: 0, fLane: 0, invuln: 0, dead: false },
    bullets: [],
    enemies: [],
    spikes: [],
    particles: [],
    stars: [],
    spawnTimer: 0,
    spawnInterval: 1.4,
    killsThisLevel: 0,
    killsNeeded: 14,
    transTimer: 0,
    transDur: 1.9,
    shakeT: 0,
    flashT: 0,
    zapFlashT: 0,
    time: 0,
    respawnTimer: 0,
    fireAccum: 0,
    oldTube: null,
    nextTube: null,
    events: [],
  };
}

export function initStars(g: GameState, viewport: Viewport): void {
  g.stars = [];
  for (let i = 0; i < 80; i++) {
    g.stars.push({
      x: Math.random() * viewport.w,
      y: Math.random() * viewport.h,
      r: Math.random() * 1.6 + 0.3,
      a: Math.random() * 0.6 + 0.2,
    });
  }
}

export function setupLevel(g: GameState, viewport: Viewport, n?: number): void {
  const shape = SHAPES[(g.level - 1) % SHAPES.length];
  const farIsPoint = shape === 'spike' || g.level % 4 === 0;
  const segCount = n || 12 + (g.level % 5);
  g.tube = new Tube(segCount, shape, farIsPoint);
  g.tube.layout(viewport);
  g.spikes = new Array(segCount).fill(null);
  g.enemies = [];
  g.bullets = [];
  g.player.lane = 0;
  g.player.fLane = 0;
  g.player.invuln = 1.2;
  g.zaps = 2;
  g.killsThisLevel = 0;
  g.killsNeeded = 12 + g.level * 2;
  g.spawnTimer = 0.6;
  g.spawnInterval = Math.max(0.45, 1.4 - g.level * 0.06);
}

export function spawnEnemy(g: GameState): void {
  const tube = g.tube;
  if (!tube) return;
  const lane = Math.floor(Math.random() * tube.n);
  const roll = Math.random();
  let type: EnemyType = 'talon';
  if (roll < 0.18) type = 'bulwark';
  else if (roll < 0.34 && g.level > 1) type = 'lancer';
  const speed = (0.16 + g.level * 0.012) * (type === 'bulwark' ? 0.7 : 1) * (0.9 + Math.random() * 0.3);
  g.enemies.push({
    type,
    lane,
    z: 1,
    speed,
    state: 'climb',
    flipTimer: 0.35 + Math.random() * 0.2,
    color: type === 'talon' ? '#ff2fd6' : type === 'bulwark' ? '#59ff8f' : '#ffb020',
  });
  g.events.push('spawn');
}
