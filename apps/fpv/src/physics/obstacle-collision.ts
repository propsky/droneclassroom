import { add, cross, dot, length, scale, sub, vec3, type Vec3 } from '../math/vec3';
import type { Obstacle } from './obstacles';

export interface Contact {
  pos: Vec3; // pushed back to the surface
  normal: Vec3; // outward
}

/** Pushes a sphere of `r` (the craft) out of one obstacle; null when not touching. */
export function contact(p: Vec3, r: number, o: Obstacle): Contact | null {
  if (o.kind === 'sphere') {
    const d = sub(p, o.center);
    const dist = length(d);
    if (dist >= o.radius + r) return null;
    const n = dist > 1e-6 ? scale(d, 1 / dist) : vec3(0, 1, 0);
    return { pos: add(o.center, scale(n, o.radius + r)), normal: n };
  }
  // Finite cylinder along `axis`: leave through the side or a cap, whichever is closer.
  const rel = sub(p, o.center);
  const along = dot(rel, o.axis);
  const radial = sub(rel, scale(o.axis, along));
  const dist = length(radial);
  const sideDepth = o.radius + r - dist;
  const capDepth = o.halfLength + r - Math.abs(along);
  if (sideDepth <= 0 || capDepth <= 0) return null;
  if (sideDepth < capDepth) {
    const n = dist > 1e-6 ? scale(radial, 1 / dist) : perpendicular(o.axis);
    return { pos: add(add(o.center, scale(o.axis, along)), scale(n, o.radius + r)), normal: n };
  }
  const n = scale(o.axis, along >= 0 ? 1 : -1);
  return { pos: add(add(o.center, scale(n, o.halfLength + r)), radial), normal: n };
}

function perpendicular(a: Vec3): Vec3 {
  const c = cross(a, Math.abs(a.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0));
  return scale(c, 1 / length(c));
}
