import { describe, expect, it } from 'vitest';
import { Tube, type Viewport } from '../tube';
import { STATE, newGame, type GameState } from '../entities';
import { update, type EngineInput } from '../game';

const VIEWPORT: Viewport = { w: 800, h: 600, isTouch: false };
const NO_INPUT: EngineInput = { dir: 0, firing: false, zapQueued: false };

// Minimal valid PLAY-state fixture. spawnTimer is set far in the future so
// incidental enemy spawns (Math.random()-driven) don't leak into tests that
// aren't about spawning — each test overrides only what it's asserting on.
function makeState(overrides: Partial<GameState> = {}): GameState {
  const tube = new Tube(16, 'circle', false);
  tube.layout(VIEWPORT);
  const g = newGame();
  g.tube = tube;
  g.state = STATE.PLAY;
  g.spawnTimer = 999;
  g.spikes = new Array(tube.n).fill(null);
  return { ...g, ...overrides };
}

describe('bullet-vs-enemy resolves before bullet-vs-spike (PLAN.md Phase 1, item 3)', () => {
  it('kills a planted lancer sitting at its own spike tip, without the spike eating the bullet', () => {
    const g = makeState({
      enemies: [
        { type: 'lancer', lane: 0, z: 0.5, speed: 0, state: 'planted', flipTimer: 0, color: '#ffb020' },
      ],
      bullets: [{ lane: 0, z: 0.47, speed: 0 }],
      spikes: [{ tipZ: 0.5 }, ...new Array(15).fill(null)],
    });

    update(g, 1 / 60, NO_INPUT, VIEWPORT);

    expect(g.enemies).toHaveLength(0); // the lancer died
    expect(g.spikes[0]).toEqual({ tipZ: 0.5 }); // spike untouched — bullet never reached it
    expect(g.score).toBeGreaterThan(0);
  });
});

describe('Lancer plants at the rim instead of dying (PLAN.md Phase 1, item 4)', () => {
  it('transitions a climbing lancer to planted, not dead, on reaching the rim', () => {
    const g = makeState({
      enemies: [{ type: 'lancer', lane: 2, z: 0.01, speed: 1, state: 'climb', flipTimer: 0, color: '#ffb020' }],
    });

    update(g, 0.02, NO_INPUT, VIEWPORT); // z: 0.01 - 1*0.02 = -0.01 <= 0

    expect(g.enemies).toHaveLength(1);
    expect(g.enemies[0].state).toBe('planted');
    expect(g.enemies[0].dead).toBeFalsy();
  });
});

describe('Bulwark reaching the rim scores nothing and splits into two Talons (PLAN.md Phase 1, item 4)', () => {
  it('gives no score/kill credit and spawns two talon entities, no bulwark remaining', () => {
    const g = makeState({
      enemies: [{ type: 'bulwark', lane: 3, z: 0.01, speed: 1, state: 'climb', flipTimer: 0, color: '#59ff8f' }],
    });
    const scoreBefore = g.score;
    const killsBefore = g.killsThisLevel;

    update(g, 0.02, NO_INPUT, VIEWPORT); // z crosses <= 0, same as the lancer test above

    expect(g.score).toBe(scoreBefore); // reaching the rim isn't a kill
    expect(g.killsThisLevel).toBe(killsBefore);
    expect(g.enemies.filter((e) => e.type === 'talon')).toHaveLength(2);
    expect(g.enemies.some((e) => e.type === 'bulwark')).toBe(false);
  });
});

describe('anisotropic per-axis tube sizing (PLAN.md Phase 1, item 1)', () => {
  it('stretches the near radius toward whichever axis has more room, within the clamp', () => {
    const landscape = new Tube(16, 'circle', false);
    landscape.layout({ w: 1000, h: 500, isTouch: false });
    expect(landscape.rNearX).toBeGreaterThan(landscape.rNearY);

    const portrait = new Tube(16, 'circle', false);
    portrait.layout({ w: 500, h: 1000, isTouch: false });
    expect(portrait.rNearY).toBeGreaterThan(portrait.rNearX);

    // ratio is bounded by the 1.55 maxStretch clamp (the 0.94 shrink factor
    // applies equally to both axes and cancels out of the ratio)
    expect(landscape.rNearX / landscape.rNearY).toBeLessThanOrEqual(1.551);
    expect(portrait.rNearY / portrait.rNearX).toBeLessThanOrEqual(1.551);
  });
});

describe('continuous fractional fLane (PLAN.md Phase 1, item 2)', () => {
  it('accumulates smoothly under sustained keyboard input rather than snapping whole lanes', () => {
    const g = makeState();
    const dt = 1 / 240;
    const steps = 60; // 0.25s of sustained rightward movement
    for (let i = 0; i < steps; i++) {
      update(g, dt, { dir: 1, firing: false, zapQueued: false }, VIEWPORT);
    }

    // mvSpeed is 9 lanes/sec, so 0.25s of movement is ~2.25 lanes of travel
    expect(g.player.fLane).toBeCloseTo(2.25, 1);
    // lane is always the nearest whole lane to the continuous position, never
    // the other way around
    expect(g.player.lane).toBe(g.tube!.wrap(Math.round(g.player.fLane)));
  });
});
