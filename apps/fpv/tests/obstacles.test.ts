import { describe, expect, it } from 'vitest';
import type { ControlFrame } from '../src/input/types';
import { DEG, vec3 } from '../src/math/vec3';
import { fromAxisAngle } from '../src/math/quat';
import { ARENAS, DOME } from '../src/physics/arena';
import { contact } from '../src/physics/obstacle-collision';
import { BALLOONS, BASKET, CROSS_TREES, DRUMS, FIELD_TREES, GRASS_OBSTACLES } from '../src/physics/obstacles';
import { airborneAt } from '../src/physics/state';
import { FlightSim } from '../src/sim/flight-sim';
import { InputTimeline } from '../src/sim/input-timeline';
import { CONFIG } from './helpers';

function fly(arena: keyof typeof ARENAS, start: ReturnType<typeof airborneAt>, sticks: Partial<ControlFrame>, ms: number) {
  const tl = new InputTimeline([{ t: 0, roll: 0, pitch: 0, yaw: 0, throttle: 0.33, arm: true, mode: 'acro', ...sticks }]);
  const sim = new FlightSim({ ...CONFIG, arena: ARENAS[arena] });
  sim.reset(sim.settings, start);
  sim.advanceTo(ms, tl);
  return sim.latest.state;
}

describe('field layout (as requested)', () => {
  it('five coloured trees form a cross, 30 m from the centre tree', () => {
    const [centre, ...arms] = CROSS_TREES;
    expect(CROSS_TREES.map((t) => t.color)).toHaveLength(5);
    for (const a of arms) expect(Math.hypot(a.x - centre!.x, a.z - centre!.z)).toBeCloseTo(30);
  });

  it('other trees stay outside the central 100 m circle and inside the 400 m field', () => {
    expect(FIELD_TREES.length).toBeGreaterThan(120);
    for (const t of FIELD_TREES) {
      expect(Math.hypot(t.x, t.z)).toBeGreaterThanOrEqual(50);
      expect(Math.max(Math.abs(t.x), Math.abs(t.z))).toBeLessThan(200);
    }
  });

  it('field trees vary in height (0.8–5× a 6–13 m base) and colour, all green; the cross keeps its own', () => {
    const heights = FIELD_TREES.map((t) => t.height);
    for (const h of heights) {
      expect(h).toBeGreaterThanOrEqual(6 * 0.8);
      expect(h).toBeLessThanOrEqual(13 * 5);
    }
    expect(Math.max(...heights) / Math.min(...heights)).toBeGreaterThan(3);
    for (const t of FIELD_TREES) {
      const hue = Number(/^hsl\((\d+),/.exec(t.color)?.[1]);
      expect(hue).toBeGreaterThanOrEqual(85);
      expect(hue).toBeLessThanOrEqual(145);
    }
    expect(new Set(FIELD_TREES.map((t) => t.color)).size).toBeGreaterThan(FIELD_TREES.length / 2);
    expect(CROSS_TREES.every((t) => t.height === 12)).toBe(true);
  });

  it('hot-air balloons: radius ≥ 10 m, over 20 m tall, bottom more than 50 m up', () => {
    for (const b of BALLOONS) {
      expect(b.radius).toBeGreaterThanOrEqual(10);
      expect(b.radius * 2 + BASKET.drop + BASKET.size).toBeGreaterThan(20);
      expect(b.center.y - b.radius - BASKET.drop - BASKET.size).toBeGreaterThan(50);
    }
  });

  it('two drums (r 5 m, 3 m) 20 m in from the stands: one standing, one lying', () => {
    for (const d of DRUMS) {
      expect(DOME.flyRadius - Math.hypot(d.center.x, d.center.z)).toBeCloseTo(20, 0);
      expect([d.radius, d.height]).toEqual([5, 3]);
    }
    expect(DRUMS.map((d) => Math.abs(d.axis.y))).toEqual([1, 0]);
  });
});

describe('collisions with objects', () => {
  it('flying fast into the centre tree crashes; the reason names the tree', () => {
    const tilted = airborneAt(vec3(0, 6, 12), fromAxisAngle(vec3(1, 0, 0), -35 * DEG), vec3(0, 0, -8));
    const s = fly('grass', tilted, { throttle: 0.4 }, 3000);
    expect(s.crashed).toBe(true);
    expect(s.crashReason).toMatch(/樹/);
    expect(Math.hypot(s.pos.x, s.pos.z)).toBeGreaterThan(1.2); // 停在樹冠錐面外（這高度錐面半徑約 1.5 m），沒鑽進樹幹
  });

  it('a craft can settle on top of the standing drum', () => {
    const d = DRUMS[0]!;
    const s = fly('dome', airborneAt(vec3(d.center.x, 3.8, d.center.z)), { throttle: 0.25 }, 4000); // a gentle sink onto the top
    expect(s.crashed).toBe(false);
    expect(s.pos.y).toBeGreaterThan(3); // resting on the 3 m top, not on the floor
  });

  it('gentle contact with a balloon pushes the craft out of it', () => {
    const b = BALLOONS[0]!;
    const inside = vec3(b.center.x, b.center.y + b.radius - 0.05, b.center.z);
    const c = contact(inside, 0.11, GRASS_OBSTACLES.find((o) => o.kind === 'sphere')!)!;
    expect(Math.hypot(c.pos.x - b.center.x, c.pos.y - b.center.y, c.pos.z - b.center.z)).toBeCloseTo(b.radius + 0.11);
  });

  it('the lying drum blocks the floor beside it (its round side, 10 m tall)', () => {
    const lying = ARENAS.dome.obstacles[1]!;
    expect(contact(vec3(-41, 9.5, -41), 0.11, lying)).not.toBeNull(); // near the top of the lying drum
    expect(contact(vec3(-41, 10.5, -41), 0.11, lying)).toBeNull();
  });
});
