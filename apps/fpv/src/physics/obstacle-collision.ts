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
  if (o.kind === 'ellipsoid') return ellipsoidContact(p, r, o.center, o.radii);
  if (o.kind === 'lathe') return latheContact(p, r, o.base, o.outline, o.maxRadius);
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

/**
 * 橢球：把它每個半徑都加上機身半徑 r，在縮放後的空間裡看成單位球，沿中心方向推出去。
 * 不是嚴格的最近點，但扁的橢球也推得乾淨，法向量用橢球表面的梯度。
 */
function ellipsoidContact(p: Vec3, r: number, c: Vec3, radii: Vec3): Contact | null {
  const [ax, ay, az] = [radii.x + r, radii.y + r, radii.z + r];
  const d = sub(p, c);
  const s = Math.hypot(d.x / ax, d.y / ay, d.z / az);
  if (s >= 1) return null;
  if (s < 1e-9) return { pos: add(c, vec3(0, ay, 0)), normal: vec3(0, 1, 0) };
  const surf = scale(d, 1 / s);
  const g = vec3(surf.x / (ax * ax), surf.y / (ay * ay), surf.z / (az * az));
  return { pos: add(c, surf), normal: scale(g, 1 / length(g)) };
}

/**
 * 旋轉體：在（離軸距離, 高度）的半平面裡，找輪廓上離機身中心最近的點。
 * 在裡面就推到那點外面 r，在外面但距離 < r 也推到 r；軸上的那條邊不是表面，略過。
 */
function latheContact(p: Vec3, r: number, base: Vec3, outline: readonly (readonly [number, number])[], maxRadius: number): Contact | null {
  const [dx, dz] = [p.x - base.x, p.z - base.z];
  const rho = Math.hypot(dx, dz);
  if (rho >= maxRadius + r) return null;
  const h = p.y - base.y;
  let best = Infinity;
  let cr = 0;
  let ch = 0;
  let inside = false;
  for (let i = 0; i < outline.length; i++) {
    const [r0, h0] = outline[i]!;
    const [r1, h1] = outline[(i + 1) % outline.length]!;
    if ((h0 > h) !== (h1 > h) && rho < r0 + ((h - h0) / (h1 - h0)) * (r1 - r0)) inside = !inside;
    if (r0 === 0 && r1 === 0) continue; // 軸
    const [er, eh] = [r1 - r0, h1 - h0];
    const len2 = er * er + eh * eh;
    const u = len2 > 0 ? Math.min(1, Math.max(0, ((rho - r0) * er + (h - h0) * eh) / len2)) : 0;
    const [qr, qh] = [r0 + u * er, h0 + u * eh];
    const d2 = (rho - qr) ** 2 + (h - qh) ** 2;
    if (d2 < best) [best, cr, ch] = [d2, qr, qh];
  }
  const dist = Math.sqrt(best);
  if (!inside && dist >= r) return null;
  // 二維的外法向：在外面是「最近點 → 機身」，在裡面反過來。
  let [nr, nh] = dist > 1e-9 ? [(rho - cr) / dist, (h - ch) / dist] : [1, 0];
  if (inside) [nr, nh] = [-nr, -nh];
  const out = rho > 1e-9 ? [dx / rho, dz / rho] : [1, 0];
  const [pr, ph] = [cr + nr * r, ch + nh * r];
  return {
    pos: vec3(base.x + out[0]! * pr, base.y + ph, base.z + out[1]! * pr),
    normal: vec3(out[0]! * nr, nh, out[1]! * nr),
  };
}
