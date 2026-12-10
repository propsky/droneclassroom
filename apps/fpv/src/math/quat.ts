import { cross, dot, vec3, type Vec3 } from './vec3';

/** Unit quaternion: rotates body-frame vectors into the world frame. */
export interface Quat {
  w: number;
  x: number;
  y: number;
  z: number;
}

export const IDENTITY: Quat = { w: 1, x: 0, y: 0, z: 0 };

export function multiply(a: Quat, b: Quat): Quat {
  return {
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  };
}

export function normalizeQuat(q: Quat): Quat {
  const n = Math.hypot(q.w, q.x, q.y, q.z);
  return { w: q.w / n, x: q.x / n, y: q.y / n, z: q.z / n };
}

export function fromAxisAngle(axis: Vec3, angle: number): Quat {
  const s = Math.sin(angle / 2);
  return { w: Math.cos(angle / 2), x: axis.x * s, y: axis.y * s, z: axis.z * s };
}

/** Rotates v by q (body → world). */
export function rotate(q: Quat, v: Vec3): Vec3 {
  const u = vec3(q.x, q.y, q.z);
  const t = cross(u, v);
  const t2 = { x: 2 * t.x, y: 2 * t.y, z: 2 * t.z };
  const c = cross(u, t2);
  return { x: v.x + q.w * t2.x + c.x, y: v.y + q.w * t2.y + c.y, z: v.z + q.w * t2.z + c.z };
}

/** Advances q by a body-frame angular velocity (rad/s) over dt seconds, exactly for constant ω. */
export function integrateBody(q: Quat, omega: Vec3, dt: number): Quat {
  const rate = Math.hypot(omega.x, omega.y, omega.z);
  if (rate < 1e-12) return q;
  const axis = { x: omega.x / rate, y: omega.y / rate, z: omega.z / rate };
  return normalizeQuat(multiply(q, fromAxisAngle(axis, rate * dt)));
}

/** Angle in degrees between the body up axis and world up (0 = level, 180 = inverted). */
export function tiltDeg(q: Quat): number {
  const up = rotate(q, vec3(0, 1, 0));
  return (Math.acos(Math.max(-1, Math.min(1, dot(up, vec3(0, 1, 0))))) * 180) / Math.PI;
}

/** Heading only: keeps rotation about world up, drops pitch and roll. */
export function yawOnly(q: Quat): Quat {
  const fwd = rotate(q, vec3(0, 0, -1));
  const right = rotate(q, vec3(1, 0, 0));
  // Use whichever horizontal projection is longer; forward is undefined when pointing straight up.
  const useFwd = Math.hypot(fwd.x, fwd.z) >= Math.hypot(right.x, right.z);
  const yaw = useFwd ? Math.atan2(-fwd.x, -fwd.z) : Math.atan2(-right.z, right.x);
  return fromAxisAngle(vec3(0, 1, 0), yaw);
}

/** The inverse rotation (for a unit quaternion). */
export const conjugate = (q: Quat): Quat => ({ w: q.w, x: -q.x, y: -q.y, z: -q.z });

/** The rotation whose body x, y, z axes point along the given orthonormal world vectors (right, up, back). */
export function fromBasis(x: Vec3, y: Vec3, z: Vec3): Quat {
  const trace = x.x + y.y + z.z;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    return normalizeQuat({ w: s / 4, x: (y.z - z.y) / s, y: (z.x - x.z) / s, z: (x.y - y.x) / s });
  }
  if (x.x > y.y && x.x > z.z) {
    const s = Math.sqrt(1 + x.x - y.y - z.z) * 2;
    return normalizeQuat({ w: (y.z - z.y) / s, x: s / 4, y: (y.x + x.y) / s, z: (z.x + x.z) / s });
  }
  if (y.y > z.z) {
    const s = Math.sqrt(1 + y.y - x.x - z.z) * 2;
    return normalizeQuat({ w: (z.x - x.z) / s, x: (y.x + x.y) / s, y: s / 4, z: (z.y + y.z) / s });
  }
  const s = Math.sqrt(1 + z.z - x.x - y.y) * 2;
  return normalizeQuat({ w: (x.y - y.x) / s, x: (z.x + x.z) / s, y: (z.y + y.z) / s, z: s / 4 });
}
