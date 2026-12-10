import { describe, expect, it } from 'vitest';
import { DIR_A, DIR_B, FIGURE8, HILL, LANE, ROAD, roadDistance, terrainContact, terrainTop, TUNNEL, worldOf } from '../src/physics/figure8';
import { BALLOONS, CROSS_TREES, FIELD_HALF, FIELD_TREES, GRASS_START } from '../src/physics/obstacles';
import { ARENAS } from '../src/physics/arena';
import { LAP, TRUCK, truckAt } from '../src/physics/truck';
import { airborneAt, restingAt } from '../src/physics/state';
import { vec3 } from '../src/math/vec3';
import { FlightSim } from '../src/sim/flight-sim';
import { InputTimeline } from '../src/sim/input-timeline';
import type { ControlFrame } from '../src/input/types';
import { CONFIG } from './helpers';

const C = FIGURE8.crossing;

describe('open field', () => {
  it('is 400 × 400 m with 12 balloons, all with their bottom above 50 m', () => {
    expect(ARENAS.grass.halfX).toBe(200);
    expect(ARENAS.grass.halfZ).toBe(200);
    expect(BALLOONS).toHaveLength(12);
    for (const b of BALLOONS) {
      expect(b.center.y - b.radius).toBeGreaterThan(50);
      expect(Math.max(Math.abs(b.center.x), Math.abs(b.center.z))).toBeLessThan(FIELD_HALF);
    }
  });

  it('has trees out to the new edge, none on the road or the hill', () => {
    expect(FIELD_TREES.some((t) => Math.max(Math.abs(t.x), Math.abs(t.z)) > 150)).toBe(true);
    for (const t of FIELD_TREES) {
      expect(roadDistance(t.x, t.z)).toBeGreaterThan(FIGURE8.roadHalfWidth + t.canopy);
      expect(terrainTop(t.x, t.z)).toBe(0);
    }
  });
});

describe('figure-8 road', () => {
  it('is one closed loop inside the field, running NE–SW, crossing itself at the hill', () => {
    const [first, last] = [ROAD[0]!, ROAD[ROAD.length - 1]!];
    expect(Math.hypot(first.x - last.x, first.z - last.z)).toBeLessThan(0.01);
    for (const r of ROAD) expect(Math.max(Math.abs(r.x), Math.abs(r.z)) + FIGURE8.roadHalfWidth).toBeLessThanOrEqual(FIELD_HALF);
    const far = ROAD.reduce((a, r) => (r.x - r.z > a.x - a.z ? r : a)); // furthest north-east
    expect(far.x).toBeGreaterThan(C.x);
    expect(far.z).toBeLessThan(C.z);
  });

  it('the hill rises at the crossing; the centre trees and the pad stay (almost) flat', () => {
    expect(terrainTop(C.x + DIR_B.x * 3, C.z + DIR_B.z * 3)).toBeGreaterThan(HILL.height - 0.5);
    for (const t of CROSS_TREES) expect(terrainTop(t.x, t.z)).toBeLessThan(0.5);
    expect(terrainTop(GRASS_START.x, GRASS_START.z)).toBe(0);
  });

  it('the tunnel is 100–300 m long with rock above its ceiling', () => {
    expect(2 * TUNNEL.halfLength).toBeGreaterThanOrEqual(100);
    expect(2 * TUNNEL.halfLength).toBeLessThanOrEqual(300);
    for (const p of [-TUNNEL.halfLength + 0.5, 0, TUNNEL.halfLength - 0.5]) {
      const w = worldOf(p, 0);
      expect(terrainTop(w.x, w.z)).toBeGreaterThan(TUNNEL.ceiling + 0.5);
    }
  });

  it('a craft fits through the tunnel along straight A without touching it', () => {
    for (let p = -TUNNEL.halfLength - 30; p <= TUNNEL.halfLength + 30; p += 0.5) {
      const w = worldOf(p, 0);
      expect(terrainContact(vec3(w.x, 2.5, w.z), 0.15)).toBeNull();
    }
  });

  it('the hill, the portal rock and the tunnel ceiling are solid', () => {
    expect(terrainContact(vec3(C.x + DIR_B.x * 20, 5, C.z + DIR_B.z * 20), 0.15)?.what).toBe('hill'); // beside the tunnel, inside the hill
    const face = worldOf(TUNNEL.halfLength + 0.05, 0);
    expect(terrainContact(vec3(face.x, TUNNEL.ceiling + 0.6, face.z), 0.15)?.what).toBe('tunnel');
    const inside = worldOf(0, 0);
    expect(terrainContact(vec3(inside.x, TUNNEL.ceiling - 0.05, inside.z), 0.15)?.normal.y).toBe(-1);
  });
});

describe('truck', () => {
  it('drives 60 km/h in the right-hand lane', () => {
    const [a, b] = [truckAt(10_000), truckAt(11_000)];
    expect(Math.hypot(b.pos.x - a.pos.x, b.pos.y - a.pos.y, b.pos.z - a.pos.z)).toBeCloseTo(TRUCK.speed, 0);
    for (const l of LANE.filter((p) => Math.hypot(p.x - C.x, p.z - C.z) > 15)) { // away from the crossing, where the other road is nearest
      const right = { x: -l.hz, z: l.hx };
      const c = ROAD.reduce((best, r) => (Math.hypot(r.x - l.x, r.z - l.z) < Math.hypot(best.x - l.x, best.z - l.z) ? r : best));
      expect((l.x - c.x) * right.x + (l.z - c.z) * right.z).toBeCloseTo(FIGURE8.laneOffset, 0);
    }
    expect(LAP).toBeGreaterThan(700);
  });

  it('goes over the hill on straight B and through the tunnel on straight A', () => {
    const ys = Array.from({ length: Math.ceil(LAP / TRUCK.speed) * 10 }, (_, i) => truckAt(i * 100).pos.y);
    expect(Math.max(...ys)).toBeGreaterThan(HILL.height - 1);
    const through = Array.from({ length: 600 }, (_, i) => truckAt(i * 100)).find((t) => Math.hypot(t.pos.x - C.x, t.pos.z - C.z) < 3 && t.pos.y < 1);
    expect(through).toBeDefined();
    expect(Math.abs(through!.dir.x * DIR_A.x + through!.dir.z * DIR_A.z)).toBeGreaterThan(0.99);
  });

  it('a craft sitting on the road is crashed by the truck', () => {
    const when = Array.from({ length: 200 }, (_, i) => 3000 + i * 100).find((t) => truckAt(t).pos.y === 0)!; // on flat road
    const at = truckAt(when).pos;
    const tl = new InputTimeline();
    for (let t = 0; t < when + 2000; t += 4) tl.push({ t, roll: 0, pitch: 0, yaw: 0, throttle: 0, arm: false, mode: 'acro' } satisfies ControlFrame);
    const sim = new FlightSim(CONFIG);
    sim.reset(sim.settings, restingAt(vec3(at.x, 0, at.z), 0.15));
    sim.advanceTo(when + 2000, tl);
    expect(sim.latest.state.crashed).toBe(true); // 沒解鎖時被撞：要解鎖才恢復，墜毀不會一閃就不見
    expect(sim.latest.state.crashReason).toContain('卡車');
  });

  /** Flies level (A mode, height held) from local (p, q) at `y` with velocity (vp, vq) along / across straight A. */
  const coast = (p: number, q: number, y: number, vp: number, vq: number) => {
    const tl = new InputTimeline();
    for (let t = 0; t < 4000; t += 4) tl.push({ t, roll: 0, pitch: 0, yaw: 0, throttle: 0.5, arm: true, mode: 'dji-a' });
    const sim = new FlightSim({ ...CONFIG, arena: { ...ARENAS.grass, movers: undefined } }); // no truck
    const w = worldOf(p, q);
    const across = { x: -DIR_A.z, z: DIR_A.x };
    sim.reset(sim.settings, airborneAt(vec3(w.x, y, w.z), undefined, vec3(DIR_A.x * vp + across.x * vq, 0, DIR_A.z * vp + across.z * vq)));
    sim.advanceTo(4000, tl);
    return sim.latest.state;
  };

  it('hitting the tunnel wall or the rock over a portal crashes', () => {
    expect(coast(0, 0, 2.5, 0, 9).crashReason).toContain('隧道');
    expect(coast(TUNNEL.halfLength + 8, 0, 6, -12, 0).crashReason).toContain('隧道');
  });

  it('flying straight through the tunnel does not', () => {
    const end = coast(-TUNNEL.halfLength - 20, 0, 2.5, 14, 0);
    expect(end.crashed).toBe(false);
  });
});
