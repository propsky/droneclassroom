import { rotate, tiltDeg } from '../math/quat';
import { DEG, sub, vec3, type Vec3 } from '../math/vec3';
import type { FlightSample } from '../sim/sample';
import type { Check, DrillResult, Point } from './types';

/** A recorded sample in pad-local terms. */
export function toPoint(s: FlightSample, origin: Vec3): Point {
  const { pos, vel, q, landed, crashed } = s.state;
  const nose = rotate(q, vec3(0, 0, -1));
  return { t: s.t, pos: sub(pos, origin), vel, headingDeg: Math.atan2(nose.x, -nose.z) / DEG, tiltDeg: tiltDeg(q), landed, crashed };
}

export const horizontal = (v: Vec3): number => Math.hypot(v.x, v.z);
export const groundDistance = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Smallest difference between two headings, degrees (0–180). */
export function headingError(a: number, b: number): number {
  const d = (((a - b) % 360) + 540) % 360 - 180;
  return Math.abs(d);
}

/** Unit vector on the ground for a heading (0 = forward −z, + = right). */
export const headingVector = (deg: number): Vec3 => vec3(Math.sin(deg * DEG), 0, -Math.cos(deg * DEG));

export const maxOf = (values: readonly number[]): number => (values.length ? Math.max(...values) : 0);

/** A check that passes when value ≤ limit. */
export const atMost = (id: string, value: number, limit: number, unit: string, label = `< ${limit} ${unit}`): Check =>
  ({ id, value, unit, target: label, ok: value <= limit });

/** A check that passes when value ≥ limit. */
export const atLeast = (id: string, value: number, limit: number, unit: string, label = `≥ ${limit} ${unit}`): Check =>
  ({ id, value, unit, target: label, ok: value >= limit });

/** A yes/no check, shown as ✓ / ✗ only. */
export const passFail = (id: string, ok: boolean): Check => ({ id, value: ok ? 1 : 0, unit: '', target: '', ok, binary: true });

/** Finished result: success only when every check passes and nothing crashed. */
export function finished(checks: Check[], crashed: boolean): DrillResult {
  return { done: true, success: !crashed && checks.every((c) => c.ok), checks, step: null };
}

export const running = (checks: Check[], step: string): DrillResult => ({ done: false, success: false, checks, step });

/** Time since the first point, ms. */
export const elapsed = (track: readonly Point[]): number => (track.length ? track[track.length - 1]!.t - track[0]!.t : 0);

/** Total signed angle swept around `center` on the ground, degrees (+ = counter-clockwise seen from above). */
export function sweptAngle(track: readonly Point[], center: Vec3): number {
  let total = 0;
  let last: number | null = null;
  for (const p of track) {
    const a = Math.atan2(-(p.pos.z - center.z), p.pos.x - center.x) / DEG; // x right, −z up the map
    if (last !== null) total += ((((a - last) % 360) + 540) % 360) - 180;
    last = a;
  }
  return total;
}
