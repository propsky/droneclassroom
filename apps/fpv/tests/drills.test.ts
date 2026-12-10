import { describe, expect, it } from 'vitest';
import { drillById } from '../src/drills/drills';
import type { DrillSide, Point } from '../src/drills/types';
import { vec3, type Vec3 } from '../src/math/vec3';

/** A flown track sampled every 50 ms from a position function (velocity from the previous point, as flown). */
function track(ms: number, at: (t: number) => Vec3, heading: (t: number) => number = () => 0, extra: (t: number) => Partial<Point> = () => ({})): Point[] {
  const pts: Point[] = [];
  for (let t = 0; t <= ms; t += 50) {
    const p = at(t);
    const b = at(Math.max(0, t - 50));
    pts.push({ t, pos: p, vel: vec3((p.x - b.x) * 20, (p.y - b.y) * 20, (p.z - b.z) * 20), headingDeg: heading(t), tiltDeg: 0, landed: false, crashed: false, ...extra(t) });
  }
  return pts;
}
const run = (id: string, pts: Point[], side: DrillSide = 'right') => drillById(id)!.evaluate(pts, side);
const failed = (id: string, pts: Point[], side?: DrillSide) => run(id, pts, side).checks.filter((c) => !c.ok).map((c) => c.id);
/** Piecewise-linear path through [time ms, position] keys. */
const via = (...keys: [number, Vec3][]) => (t: number): Vec3 => {
  const after = keys.findIndex(([k]) => k > t);
  const i = after < 0 ? keys.length - 1 : Math.max(0, after - 1); // past the last key: stay there
  const [t0, a] = keys[i]!;
  const [t1, b] = keys[Math.min(i + 1, keys.length - 1)]!;
  const f = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 1;
  return vec3(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f);
};

describe('Level 1 drills', () => {
  it('hover: 10 s inside the circle and band passes; drifting 2 m fails; not over before 10 s', () => {
    expect(run('hover', track(10_000, () => vec3(0.3, 3.2, -6))).success).toBe(true);
    expect(failed('hover', track(10_000, (t) => vec3(t / 5000, 3, -6)))).toEqual(['drift']);
    expect(run('hover', track(5000, () => vec3(0, 3, -6))).done).toBe(false);
  });

  it('altitude: holding 6, 9 and 3 m passes; overshooting 1 m fails', () => {
    const good = via([0, vec3(0, 3, -6)], [2000, vec3(0, 6, -6)], [4500, vec3(0, 6, -6)], [6500, vec3(0, 9, -6)], [9000, vec3(0, 9, -6)], [12000, vec3(0, 3, -6)], [15000, vec3(0, 3, -6)]);
    expect(run('altitude', track(15_000, good)).success).toBe(true);
    const over = via([0, vec3(0, 3, -6)], [2000, vec3(0, 7, -6)], [2500, vec3(0, 6, -6)], [5000, vec3(0, 6, -6)], [7000, vec3(0, 9, -6)], [9500, vec3(0, 9, -6)], [12500, vec3(0, 3, -6)], [15000, vec3(0, 3, -6)]);
    expect(failed('altitude', track(15_000, over))).toEqual(['overshoot']);
  });

  it('line: stopping on the line passes; stopping 5 m past it or dipping 1.5 m fails', () => {
    const fly = (stopZ: number, dip = 0) => track(12_000, via([0, vec3(0, 3, 0)], [4000, vec3(0, 3 - dip, -20)], [8000, vec3(0, 3, stopZ)], [12_000, vec3(0, 3, stopZ)]));
    expect(run('line', fly(-35.5)).success).toBe(true);
    expect(failed('line', fly(-40))).toEqual(['stop']);
    expect(failed('line', fly(-35, 1.5))).toEqual(['height']);
  });

  it('speed: accelerate, coast at 7 m/s and stop on the last line passes; never slowing fails', () => {
    const good = via([0, vec3(0, 3, 0)], [3500, vec3(0, 3, -25)], [6360, vec3(0, 3, -45)], [10_500, vec3(0, 3, -65)], [12_500, vec3(0, 3, -65)]); // 7 m/s, 7 m/s, then brake
    expect(failed('speed', track(12_500, good))).toEqual([]);
    const noBrake = via([0, vec3(0, 3, 0)], [3500, vec3(0, 3, -25)], [6360, vec3(0, 3, -45)], [9200, vec3(0, 3, -65)], [20_000, vec3(0, 3, -130)]);
    expect(failed('speed', track(45_000, noBrake))).toEqual(['stop']);
  });

  it('sideways and reverse: the right heading passes; turning the nose or flying too fast fails', () => {
    const line = via([0, vec3(0, 3, 0)], [10_000, vec3(0, 3, -36)]);
    expect(run('sideways', track(10_000, line, () => 90), 'right').success).toBe(true);
    expect(run('sideways', track(10_000, line, () => -90), 'left').success).toBe(true);
    expect(failed('sideways', track(10_000, line, () => 45), 'right')).toEqual(['heading']);
    expect(run('reverse', track(10_000, line, () => 180)).success).toBe(true);
    expect(failed('reverse', track(4000, via([0, vec3(0, 3, 0)], [4000, vec3(0, 3, -36)]), () => 180))).toEqual(['maxSpeed']);
  });

  it('turns: the square through all four gates passes; missing one fails; left mirrors right', () => {
    const square = (s: number, offset = 0) => via([0, vec3(0, 3, 0)], [5000, vec3(0, 3, -25)], [10_000, vec3(20 * s, 3, -25 + offset)], [15_000, vec3(20 * s, 3, -5)], [20_000, vec3(0, 3, -5)], [21_000, vec3(0, 3, -5)]);
    const heading = (s: number) => (t: number) => (t < 5000 ? 0 : t < 10_000 ? 90 * s : t < 15_000 ? 180 : -90 * s);
    expect(run('turns', track(21_000, square(1)), 'right').success).toBe(true);
    expect(run('turns', track(21_000, square(-1), heading(-1)), 'left').success).toBe(true);
    expect(failed('turns', track(21_000, via([0, vec3(0, 3, 0)], [5000, vec3(0, 3, -25)], [10_000, vec3(20, 8, -25)], [15_000, vec3(20, 3, -5)], [20_000, vec3(0, 3, -5)])), 'right')).toEqual(['gates']);
  });

  it('circle: a full lap at 15 m passes; 18 m fails; the figure 8 needs both loops and a tidy crossing', () => {
    const lap = (r: number, dir: number, c = vec3(-15, 0, -45), from = 0) => (t: number) => {
      const a = from + dir * (t / 20_000) * 2 * Math.PI;
      return vec3(c.x + r * Math.cos(a), 3, c.z - r * Math.sin(a));
    };
    expect(run('circle', track(20_500, lap(15, 1)), 'left').success).toBe(true);
    expect(failed('circle', track(20_500, lap(18, 1)), 'left')).toEqual(['radius']);
    const eight = (t: number) => (t <= 20_000 ? lap(15, -1, vec3(-15, 0, -45), Math.PI / 2)(t) : lap(15, 1, vec3(-15, 0, -75), -Math.PI / 2)(t - 20_000));
    const result = run('circle', track(40_500, eight), 'eight');
    expect(result.checks.find((c) => c.id === 'laps')?.value).toBe(2);
    expect(result.success).toBe(true);
  });

  it('landing: a soft touchdown on the target passes; landing 1 m off fails', () => {
    const land = (x: number) => track(6000, via([0, vec3(0, 4, -8)], [4000, vec3(x, 0.5, 0)], [6000, vec3(x, 0.1, 0)]), () => 180, (t) => ({ landed: t >= 6000 }));
    expect(run('landing', land(0.2)).success).toBe(true);
    expect(failed('landing', land(1))).toEqual(['miss']);
  });
});
