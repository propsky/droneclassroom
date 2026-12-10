import { DEG, vec3, type Vec3 } from '../math/vec3';
import { STEADY, type PilotStyle, type Setpoint } from './demo-pilot';
import { towardTree } from './loop-drills';
import type { DrillId, DrillSide } from './types';

/**
 * The demo pilot's path for each drill, and how each mistake changes the path or the pilot.
 * All numbers are [GUESS]; tests check that the correct demos pass and the mistakes do not.
 */
export interface DemoPlan {
  plan: (t: number) => Setpoint | null;
  style: PilotStyle;
}

const H = 3;
const still = (pos: Vec3, headingDeg = 0): Setpoint => ({ pos, vel: vec3(), headingDeg });
const smooth = (f: number) => (f <= 0 ? 0 : f >= 1 ? 1 : f * f * (3 - 2 * f));
const dsmooth = (f: number) => (f <= 0 || f >= 1 ? 0 : 6 * f * (1 - f));

/** Distance along a straight run with trapezoidal speed (accelerate, cruise, brake to a stop). */
function trapezoid(dist: number, vmax: number, acc: number) {
  const v = Math.min(vmax, Math.sqrt(dist * acc)); // short runs never reach vmax
  const ta = v / acc;
  const tc = (dist - v * ta) / v;
  const total = 2 * ta + tc;
  const at = (t: number): { s: number; v: number } => {
    if (t <= 0) return { s: 0, v: 0 };
    if (t < ta) return { s: 0.5 * acc * t * t, v: acc * t };
    if (t < ta + tc) return { s: 0.5 * v * ta + v * (t - ta), v };
    if (t < total) { const r = total - t; return { s: dist - 0.5 * acc * r * r, v: acc * r }; }
    return { s: dist, v: 0 };
  };
  return { at, total: total * 1000 };
}

/** Straight run along −z from z = 0, holding `headingDeg`, then a hold at the end. */
function line(dist: number, vmax: number, acc: number, headingDeg = 0, x = (_t: number) => 0, holdMs = 2000): (t: number) => Setpoint | null {
  const run = trapezoid(dist, vmax, acc);
  return (t) => {
    if (t > run.total + holdMs) return null;
    const { s, v } = run.at(t / 1000);
    return { pos: vec3(x(t), H, -s), vel: vec3(0, 0, -v), headingDeg };
  };
}

/** Height keyframes [ms, m] with smooth moves between them, over the hover spot. */
function heights(keys: [number, number][]): (t: number) => Setpoint | null {
  return (t) => {
    const end = keys[keys.length - 1]!;
    if (t > end[0]) return null;
    const i = keys.findIndex(([k]) => k > t);
    const [t0, y0] = keys[Math.max(0, i - 1)]!;
    const [t1, y1] = keys[i < 0 ? keys.length - 1 : i]!;
    const f = t1 > t0 ? (t - t0) / (t1 - t0) : 1;
    return { pos: vec3(0, y0 + (y1 - y0) * smooth(f), -6), vel: vec3(0, ((y1 - y0) * dsmooth(f) * 1000) / Math.max(1, t1 - t0), 0), headingDeg: 0 };
  };
}

/** Points along a polyline at constant speed, heading along the path. */
function polyline(points: Vec3[], speed: number, holdMs = 1000): (t: number) => Setpoint | null {
  const legs = points.slice(1).map((b, i) => ({ a: points[i]!, b, len: Math.hypot(b.x - points[i]!.x, b.z - points[i]!.z) }));
  const total = legs.reduce((s, l) => s + l.len, 0);
  return (t) => {
    let d = (t / 1000) * speed;
    if (d > total + (holdMs / 1000) * speed) return null;
    for (const l of legs) {
      if (d <= l.len) {
        const u = vec3((l.b.x - l.a.x) / l.len, 0, (l.b.z - l.a.z) / l.len);
        return { pos: vec3(l.a.x + u.x * d, H, l.a.z + u.z * d), vel: vec3(u.x * speed, 0, u.z * speed), headingDeg: Math.atan2(u.x, -u.z) / DEG };
      }
      d -= l.len;
    }
    const lastLeg = legs[legs.length - 1]!;
    return still(vec3(lastLeg.b.x, H, lastLeg.b.z), Math.atan2(lastLeg.b.x - lastLeg.a.x, -(lastLeg.b.z - lastLeg.a.z)) / DEG);
  };
}

/** Laps around a centre at `speed` (dir +1 = counter-clockwise seen from above), from angle a0. */
function laps(center: Vec3, radius: (lapFraction: number) => number, a0: number, dir: number, speed: number, ms: number): (t: number) => Setpoint | null {
  return (t) => {
    if (t > ms) return null;
    const r = radius(t / ms);
    const a = a0 + dir * (speed / r) * (t / 1000);
    const pos = vec3(center.x + r * Math.cos(a), H, center.z - r * Math.sin(a));
    const vel = vec3(-dir * speed * Math.sin(a), 0, -dir * speed * Math.cos(a));
    return { pos, vel, headingDeg: Math.atan2(vel.x, -vel.z) / DEG };
  };
}

const GREY = vec3(-15, 0, -45);
const BLUE = vec3(-15, 0, -75);
const lapMs = (r: number, speed: number) => ((2 * Math.PI * r) / speed) * 1000 + 300;

export function demoPlan(id: DrillId, side: DrillSide, mistake: string | null): DemoPlan {
  const s = side === 'left' ? -1 : 1;
  const m = mistake;
  switch (id) {
    case 'hover':
      return {
        plan: (t) => (t > 11_000 ? null : still(vec3(0, m === 'oscillation' ? H + 0.9 * Math.sin((2 * Math.PI * t) / 2500) : H, -6))),
        style: m === 'drift' ? { ...STEADY, posGain: 0, velGain: 0, bias: { roll: 0.04, pitch: 0.02 } } : STEADY,
      };
    case 'altitude': {
      const over = m === 'overshoot' ? 1.3 : 0;
      const keys: [number, number][] = [[0, 3], [1000, 3], [3500, 6 + over], [4500, 6], [7500, 6], [10_000, 9 + over], [11_000, 9], [14_000, 9], [17_500, 3 - over], [18_500, 3], [21_500, 3]];
      const plan = heights(keys);
      return { plan: m === 'hunting' ? (t) => { const sp = plan(t); return sp && { ...sp, pos: vec3(0, sp.pos.y + 1.2 * Math.sin((2 * Math.PI * t) / 2600), -6) }; } : plan, style: STEADY };
    }
    case 'line':
      return { plan: line(m === 'late-brake' ? 41 : 35, 6, m === 'no-throttle' ? 4 : 2.5), style: m === 'no-throttle' ? { ...STEADY, tiltComp: false, altGain: 0.4, altDamp: 0.4 } : STEADY };
    case 'speed':
      return { plan: line(m === 'no-decel' ? 110 : 65, 7, 2.5), style: STEADY };
    case 'sideways': {
      const over = m === 'over-roll';
      return { plan: line(36, over ? 7 : 3, over ? 5 : 1.5, 90 * s), style: over ? { ...STEADY, tiltComp: false, altGain: 0.4, altDamp: 0.4 } : STEADY };
    }
    case 'reverse': {
      if (m === 'too-fast') return { plan: line(36, 7, 3, 180), style: STEADY };
      const x = m === 'confused' ? (t: number) => 3 * smooth((t - 2000) / 2500) : undefined;
      return { plan: line(36, 3, 1.5, 180, x), style: STEADY };
    }
    case 'turns': {
      const wide = m === 'wide' ? 4 : 0;
      const pts = [vec3(0, 0, 0), vec3(0, 0, -25 - wide), vec3((20 + wide) * s, 0, -25 - wide), vec3((20 + wide) * s, 0, -5), vec3(0, 0, -5)];
      return { plan: polyline(pts, m === 'drift' ? 8 : 4), style: m === 'drift' ? { ...STEADY, posGain: 0.4, velGain: 0.8 } : STEADY };
    }
    case 'circle': {
      const r = (f: number) => (m === 'spiral' ? 15 - 4 * f : 15);
      if (side !== 'eight') return { plan: laps(GREY, r, 0, s === -1 ? 1 : -1, 5, lapMs(15, 5)), style: STEADY };
      const one = laps(GREY, r, Math.PI / 2, -1, 5, lapMs(15, 5));
      const r2 = m === 'uneven' ? 18.5 : 15;
      const two = laps(vec3(BLUE.x, 0, BLUE.z + 15 - r2), () => r2, -Math.PI / 2, 1, 5, lapMs(r2, 5));
      const t1 = lapMs(15, 5) - 300;
      return { plan: (t) => (t <= t1 ? one(t) : two(t - t1)), style: STEADY };
    }
    case 'orbit': { // two laps at 8 m, the nose kept on the tree
      const r = (f: number) => (m === 'spiral' ? 8 - 3 * f : 8);
      const ring = laps(GREY, r, 0, s === -1 ? 1 : -1, 3, 2 * lapMs(8, 3));
      const facing = m === 'nose-off' ? 50 : 0;
      return {
        plan: (t) => {
          const sp = ring(t);
          return sp && { ...sp, headingDeg: towardTree(sp.pos) + facing };
        },
        style: STEADY,
      };
    }
    case 'landing': {
      const missBy = m === 'drift' ? 1.2 : 0;
      const plan = (t: number): Setpoint | null => {
        if (t > 16_000) return null;
        const f = smooth(t / 5000);
        const y = t < 5000 ? 4 - 3 * f : 1 - 0.4 * ((t - 5000) / 1000);
        return { pos: vec3(missBy * f, y, -8 + 8 * f), vel: vec3(0, t < 5000 ? 0 : -0.4, 0), headingDeg: 180 };
      };
      return { plan, style: m === 'chop' ? { ...STEADY, cutBelow: 1.3 } : STEADY };
    }
  }
}
