import { add, dot, length, scale, sub, vec3, type Vec3 } from '../math/vec3';
import { contact } from './obstacle-collision';
import type { Obstacle } from './obstacles';

/** 障礙物的外接球（先用它快速排除，大部分樹離視線很遠）。 */
function bound(o: Obstacle): { center: Vec3; radius: number } {
  switch (o.kind) {
    case 'sphere': return { center: o.center, radius: o.radius };
    case 'cylinder': return { center: o.center, radius: Math.hypot(o.radius, o.halfLength) };
    case 'ellipsoid': return { center: o.center, radius: Math.max(o.radii.x, o.radii.y, o.radii.z) };
    case 'lathe': {
      const top = Math.max(...o.outline.map(([, y]) => y));
      return { center: add(o.base, vec3(0, top / 2, 0)), radius: Math.hypot(o.maxRadius, top / 2) };
    }
  }
}

const STEP_M = 0.2;

/**
 * CREAFLY：從 `from`（外部相機）看 `to`（無人機）中間有沒有被障礙物擋住。兩端各留 `clear` m 不算
 * （無人機貼著樹、相機剛好在樹冠邊上時不要一直閃）。外接球排除後，在視線穿過外接球的那一段逐點用碰撞外形判斷。
 */
export function lineBlocked(from: Vec3, to: Vec3, obstacles: readonly Obstacle[], clear = 0.4): boolean {
  const d = sub(to, from);
  const len = length(d);
  if (len <= 2 * clear) return false;
  const u = scale(d, 1 / len);
  for (const o of obstacles) {
    const b = bound(o);
    const along = dot(sub(b.center, from), u);
    const off = length(sub(b.center, add(from, scale(u, along))));
    if (off > b.radius) continue;
    const half = Math.sqrt(b.radius * b.radius - off * off);
    const a0 = Math.max(clear, along - half);
    const a1 = Math.min(len - clear, along + half);
    for (let a = a0; a <= a1; a += STEP_M) if (contact(add(from, scale(u, a)), 0, o)) return true;
  }
  return false;
}
