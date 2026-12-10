import { GRAVITY, maxThrustN, type DroneSpec } from '../config/drone';
import type { FcSettings } from '../fc/command';
import { pilotRates, stickForRate, type RateAxis } from '../fc/rates';
import { stickFor } from '../fc/throttle';
import { conjugate, fromBasis, rotate, type Quat } from '../math/quat';
import { add, cross, DEG, dot, length, normalize, scale, sub, vec3, type Vec3 } from '../math/vec3';
import { airborneAt, type DroneState } from '../physics/state';
import type { FlightSample } from '../sim/sample';

/**
 * Orbiting a tree with the thrust tilted towards it (Trippy Spin): a 4AX has no lift, so the thrust
 * alone holds the height (its vertical part) and pulls round the circle (its horizontal part). The
 * pilot wants a force, points the body's up along it with the nose facing out, and turns that into
 * sticks — so the demo is plain stick input, flown again exactly by the simulator.
 */
export const TREES = { grey: vec3(-15, 0, -45), blue: vec3(-15, 0, -75) } as const; // pad-local (grass field)
export type Tree = keyof typeof TREES;
export interface OrbitSpec { tree: Tree; radius: number; tiltDeg: number; dir: 1 | -1; height: number } // dir: the way round (+1 = increasing atan2(z, x)); height above the ground

const Y = vec3(0, 1, 0);
/** Speed at which a level circle of `radius` needs the thrust tilted `tiltDeg` from vertical. */
export const orbitSpeed = (radius: number, tiltDeg: number): number => Math.sqrt(GRAVITY * Math.tan(tiltDeg * DEG) * radius);

const frameAt = (center: Vec3, pos: Vec3, dir: 1 | -1) => {
  const rel = vec3(pos.x - center.x, 0, pos.z - center.z);
  const d = Math.max(length(rel), 0.1);
  const out = scale(rel, 1 / d); // outward
  return { d, out, along: scale(vec3(out.z, 0, -out.x), -dir) }; // travel direction round the circle
};

/**
 * Attitude with the body up along `up` and the nose facing out: square to up and to the travel
 * direction, so it lies in the outward-vertical plane (a projection of `out` would twist sideways).
 */
function attitude(up: Vec3, out: Vec3, along: Vec3): Quat {
  const side = normalize(cross(along, up));
  const nose = dot(side, out) >= 0 ? side : scale(side, -1);
  const back = scale(nose, -1);
  return fromBasis(cross(up, back), up, back);
}

/** The force (N) that keeps the craft on the circle at the right speed and height. */
function force(o: OrbitSpec, center: Vec3, s: { pos: Vec3; vel: Vec3 }, drone: DroneSpec): Vec3 {
  const { d, out, along } = frameAt(center, s.pos, o.dir);
  const speed = orbitSpeed(o.radius, o.tiltDeg);
  const vt = dot(s.vel, along);
  const vr = dot(s.vel, out);
  const radial = -(vt * vt) / d - 4 * (d - o.radius) - 3 * vr;
  const tangential = 2 * (speed - vt);
  const vertical = 3 * (center.y + o.height - s.pos.y) - 2.5 * s.vel.y + GRAVITY;
  const dragBack = scale(s.vel, drone.linearDrag + drone.dragCoeff * length(s.vel)); // what the air takes away
  return add(scale(add(add(scale(out, radial), scale(along, tangential)), scale(Y, vertical)), drone.massKg), dragBack);
}

/** Mid-orbit start: on the circle (east of the tree), at speed, already tilted. */
export function orbitStart(o: OrbitSpec, center: Vec3, drone: DroneSpec): DroneState {
  const pos = add(center, vec3(o.radius, o.height, 0));
  const { along, out } = frameAt(center, pos, o.dir);
  const vel = scale(along, orbitSpeed(o.radius, o.tiltDeg));
  return airborneAt(pos, attitude(normalize(force(o, center, { pos, vel }, drone)), out, along), vel);
}

const ATTITUDE_GAIN = 10; // 1/s [GUESS]
const clampRate = (v: number) => Math.max(-900, Math.min(900, v));

/** Sticks for one moment of the orbit. */
export function orbitSticks(o: OrbitSpec, center: Vec3, s: FlightSample, drone: DroneSpec, fc: FcSettings): Record<RateAxis | 'throttle', number> {
  const f = force(o, center, s.state, drone);
  const up = normalize(f);
  const { out, along } = frameAt(center, s.state.pos, o.dir);
  const want = attitude(up, out, along);
  const q = s.state.q;
  const err = (axis: Vec3) => cross(rotate(q, axis), rotate(want, axis)); // turn that lines the axis up
  const turn = add(scale(add(err(Y), err(vec3(0, 0, -1))), ATTITUDE_GAIN), scale(Y, (-o.dir * orbitSpeed(o.radius, o.tiltDeg)) / o.radius)); // the circle turns the frame about −Y for dir +1
  const rates = pilotRates(rotate(conjugate(q), turn));
  const share = Math.min(1, length(f) / maxThrustN(drone));
  const throttle = stickFor(share ** (1 / drone.thrustExponent), fc.throttle) ?? (share > 0.5 ? 1 : 0);
  return {
    roll: stickForRate(clampRate(rates.roll), fc.rates, 'roll'), pitch: stickForRate(clampRate(rates.pitch), fc.rates, 'pitch'),
    yaw: stickForRate(clampRate(rates.yaw), fc.rates, 'yaw'), throttle,
  };
}

/** Signed angle (deg) swept round `center` between two positions. */
export function sweptDeg(center: Vec3, a: Vec3, b: Vec3): number {
  const ang = (p: Vec3) => Math.atan2(p.z - center.z, p.x - center.x);
  let d = (ang(b) - ang(a)) / DEG;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d; // + = the dir +1 way round
}
