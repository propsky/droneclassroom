import { vec3, type Vec3 } from '../math/vec3';
import { LANE } from './figure8';
import type { Obstacle } from './obstacles';

/** Truck on the figure-8: 60 km/h in the right-hand lane, position set by the sim clock (replays match). */
export const TRUCK = { speed: 60 / 3.6, length: 10, width: 2.5, height: 3.6, startFraction: 0.3 } as const; // m/s, m; starts 30 % of a lap on (the NE loop), away from the tunnel

const cumulative: number[] = [0];
for (let i = 1; i < LANE.length; i++) {
  const [a, b] = [LANE[i - 1]!, LANE[i]!];
  cumulative.push(cumulative[i - 1]! + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
}
/** One lap of the lane, m. */
export const LAP = cumulative[cumulative.length - 1]!;

export interface TruckPose {
  pos: Vec3; // centre of the wheels' contact patch (on the road)
  dir: Vec3; // unit, direction of travel (follows the slope)
  vel: Vec3; // m/s
}

/** Where the truck is `tMs` after the start of the attempt. */
export function truckAt(tMs: number): TruckPose {
  const s = (((TRUCK.startFraction * LAP + (TRUCK.speed * tMs) / 1000) % LAP) + LAP) % LAP;
  let lo = 0;
  let hi = cumulative.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cumulative[mid]! <= s) lo = mid;
    else hi = mid;
  }
  const [a, b] = [LANE[lo]!, LANE[hi]!];
  const seg = cumulative[hi]! - cumulative[lo]! || 1;
  const k = (s - cumulative[lo]!) / seg;
  const d = vec3((b.x - a.x) / seg, (b.y - a.y) / seg, (b.z - a.z) / seg);
  return {
    pos: vec3(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k),
    dir: d,
    vel: vec3(d.x * TRUCK.speed, d.y * TRUCK.speed, d.z * TRUCK.speed),
  };
}

/** The truck as a collision body (a cylinder along its length) at `tMs`. */
export function truckObstacles(tMs: number): readonly Obstacle[] {
  const t = truckAt(tMs);
  const radius = TRUCK.height / 2;
  return [{
    kind: 'cylinder', name: 'truck', axis: t.dir, radius, halfLength: TRUCK.length / 2, vel: t.vel,
    center: vec3(t.pos.x, t.pos.y + radius, t.pos.z),
  }];
}
