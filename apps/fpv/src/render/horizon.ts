import { rotate, type Quat } from '../math/quat';
import { DEG, dot, vec3, type Vec3 } from '../math/vec3';

/** Pinhole view of a camera looking along its −Z (Three.js and body-frame convention). */
export interface View {
  right: Vec3;
  up: Vec3;
  fwd: Vec3;
  tanH: number; // tan(horizontal FOV / 2)
  tanV: number; // tan(vertical FOV / 2)
}

export function cameraView(q: Quat, vFovDeg: number, aspect: number): View {
  const tanV = Math.tan((vFovDeg * DEG) / 2);
  return { right: rotate(q, vec3(1, 0, 0)), up: rotate(q, vec3(0, 1, 0)), fwd: rotate(q, vec3(0, 0, -1)), tanH: tanV * aspect, tanV };
}

/** World direction → normalized screen coords (x right, y up, ±1 at the edges); null if behind. */
export function project(v: View, d: Vec3): { x: number; y: number } | null {
  const z = dot(d, v.fwd);
  if (z <= 1e-6) return null;
  return { x: dot(d, v.right) / z / v.tanH, y: dot(d, v.up) / z / v.tanV };
}

/**
 * The true horizon (world-horizontal directions) as a screen line a·x + b·y + c = 0.
 * The expression is the world height of the ray through (x, y): negative = ground side.
 */
export function horizonLine(v: View): { a: number; b: number; c: number } {
  return { a: v.right.y * v.tanH, b: v.up.y * v.tanV, c: v.fwd.y };
}

/** Two far-apart points on the horizon line, or null if it is not on screen. */
export function horizonSegment(v: View): [{ x: number; y: number }, { x: number; y: number }] | null {
  const { a, b, c } = horizonLine(v);
  const span = 3; // past the screen edges so the line always reaches them
  if (Math.abs(b) >= Math.abs(a)) {
    const y = (x: number) => -(c + a * x) / b;
    const p: [{ x: number; y: number }, { x: number; y: number }] = [{ x: -span, y: y(-span) }, { x: span, y: y(span) }];
    return Math.min(p[0].y, p[1].y) > span || Math.max(p[0].y, p[1].y) < -span ? null : p;
  }
  const x = (y: number) => -(c + b * y) / a;
  const p: [{ x: number; y: number }, { x: number; y: number }] = [{ x: x(-span), y: -span }, { x: x(span), y: span }];
  return Math.min(p[0].x, p[1].x) > span || Math.max(p[0].x, p[1].x) < -span ? null : p;
}

/** Direction at elevation `deg` above the horizon, in the camera's heading. */
export function elevationDir(v: View, deg: number): Vec3 {
  let hx = v.fwd.x;
  let hz = v.fwd.z;
  if (Math.hypot(hx, hz) < 1e-3) {
    // Looking straight up/down: use the camera's up (or down) as the heading.
    const s = v.fwd.y > 0 ? -1 : 1;
    hx = s * v.up.x;
    hz = s * v.up.z;
  }
  const n = Math.hypot(hx, hz);
  const e = deg * DEG;
  return vec3((Math.cos(e) * hx) / n, Math.sin(e), (Math.cos(e) * hz) / n);
}

/** Heading of a body attitude in degrees, 0 = the start direction (−Z), clockwise seen from above. */
export function headingDeg(q: Quat): number {
  const f = rotate(q, vec3(0, 0, -1));
  const h = Math.atan2(f.x, -f.z) / DEG;
  return (h + 360) % 360;
}
