import { t } from '../i18n/i18n';
import { add, dot, length, scale, sub, vec3 } from '../math/vec3';
import { contact } from './obstacle-collision';
import { tiltDeg, yawOnly } from '../math/quat';
import { ceilingAt, type Arena } from './arena';
import type { DroneState } from './state';

export const CRASH_SPEED = 3; // m/s into a surface [GUESS]
export const LAND_MAX_TILT = 45; // deg [GUESS]

const crash = (s: DroneState, reason: string): DroneState => ({
  ...s,
  vel: { x: 0, y: 0, z: 0 },
  omega: { x: 0, y: 0, z: 0 },
  crashed: true,
  crashReason: reason,
});

const STILL = vec3(0, 0, 0);
const GENTLE_SLOPE = 0.8; // terrain normal's up part above this: you can land there (≈ 37°)

/** A craft resting on the ground is still hit by a moving obstacle (the truck). */
export function hitWhileLanded(s: DroneState, arena: Arena, radius: number, tMs: number): DroneState {
  const o = arena.movers?.(tMs).find((m) => contact(s.pos, radius, m));
  return o ? crash(s, t('crash.hit', { what: t(`crash.${o.name}` as const), speed: length(o.vel ?? STILL).toFixed(1) })) : s;
}

/** Keeps the craft inside the arena. Hard hits crash; gentle floor (or gentle hillside) contact lands. `tMs` places moving obstacles. */
export function resolveCollisions(s: DroneState, arena: Arena, radius: number, tMs = 0): DroneState {
  let { pos, vel } = s;
  const hit: string[] = [];
  const wall = (axis: 'x' | 'z', half: number, name: string) => {
    const limit = half - radius;
    if (Math.abs(pos[axis]) <= limit) return;
    const into = Math.sign(pos[axis]) * vel[axis];
    pos = { ...pos, [axis]: Math.sign(pos[axis]) * limit };
    if (into > CRASH_SPEED) hit.push(t('crash.hit', { what: name, speed: into.toFixed(1) }));
    if (into > 0) vel = { ...vel, [axis]: 0 };
  };
  if (arena.dome) {
    // Round wall at the front of the stands: push back along the radius.
    const r = Math.hypot(pos.x, pos.z);
    const limit = arena.dome.flyRadius - radius;
    if (r > limit) {
      const n = { x: pos.x / r, z: pos.z / r };
      const into = vel.x * n.x + vel.z * n.z;
      pos = { ...pos, x: n.x * limit, z: n.z * limit };
      if (into > CRASH_SPEED) hit.push(t('crash.hit', { what: t('crash.stands'), speed: into.toFixed(1) }));
      if (into > 0) vel = { ...vel, x: vel.x - into * n.x, z: vel.z - into * n.z };
    }
  } else {
    wall('x', arena.halfX, t(arena.ceiling === null ? 'crash.boundary' : 'crash.sideWall'));
    wall('z', arena.halfZ, t(arena.ceiling === null ? 'crash.boundary' : 'crash.endWall'));
  }
  for (const o of arena.movers ? [...arena.obstacles, ...arena.movers(tMs)] : arena.obstacles) {
    const c = contact(pos, radius, o);
    if (!c) continue;
    const into = -dot(sub(vel, o.vel ?? STILL), c.normal); // closing speed toward the surface
    pos = c.pos;
    if (into > CRASH_SPEED) hit.push(t('crash.hit', { what: t(`crash.${o.name}` as const), speed: into.toFixed(1) }));
    if (into > 0) vel = add(vel, scale(c.normal, into)); // slide along it
  }
  let onSlope = false;
  const ground = arena.terrain?.(pos, radius);
  if (ground) {
    const into = -dot(vel, ground.normal);
    pos = ground.pos;
    onSlope = ground.normal.y > GENTLE_SLOPE;
    if (into > CRASH_SPEED) hit.push(onSlope ? t('crash.ground', { speed: into.toFixed(1) }) : t('crash.hit', { what: t(`crash.${ground.what}`), speed: into.toFixed(1) }));
    if (into > 0) vel = add(vel, scale(ground.normal, into));
  }
  const roof = ceilingAt(arena, pos.x, pos.z);
  if (roof !== null && pos.y > roof - radius) {
    if (vel.y > CRASH_SPEED) hit.push(t('crash.hit', { what: t('crash.ceiling'), speed: vel.y.toFixed(1) }));
    pos = { ...pos, y: roof - radius };
    vel = { ...vel, y: Math.min(0, vel.y) };
  }
  let next: DroneState = { ...s, pos, vel };
  if (hit.length) return crash(next, hit.join(' + '));
  if (onSlope && length(vel) < 0.5) { // settled on a gentle hillside: land like on the floor
    const tilt = tiltDeg(s.q);
    if (tilt > LAND_MAX_TILT) return crash(next, t('crash.landTilt', { tilt: tilt.toFixed(0) }));
    return { ...next, vel: STILL, omega: STILL, q: yawOnly(s.q), landed: true };
  }
  if (pos.y >= radius) return next;

  const speed = length(vel);
  const tilt = tiltDeg(s.q);
  next = { ...next, pos: { ...pos, y: radius } };
  if (speed > CRASH_SPEED) return crash(next, t('crash.ground', { speed: speed.toFixed(1) }));
  if (tilt > LAND_MAX_TILT) return crash(next, t('crash.landTilt', { tilt: tilt.toFixed(0) }));
  return { ...next, vel: { x: 0, y: 0, z: 0 }, omega: { x: 0, y: 0, z: 0 }, q: yawOnly(s.q), landed: true };
}
