import { vec3, type Vec3 } from '../math/vec3';
import type { Contact } from './obstacle-collision';

/**
 * Figure-8 road on the open field (north = −z, east = +x). Two loops on the NE–SW axis joined by two
 * straights that cross at 60°. At the crossing a hill carries straight B over straight A, which runs
 * through a tunnel and open cuts. Two lanes, traffic keeps right. Own design; sizes are [GUESS].
 */
export const FIGURE8 = {
  crossing: { x: -68, z: -68 }, // NW of the centre: clear of the centre trees and the pad
  loopOffset: 105, // m, crossing → loop centre along the axis
  halfAngleDeg: 30, // each straight leaves the axis by this much
  roadHalfWidth: 5, // m, 10 m road
  laneOffset: 2.5, // m right of the centre line
} as const;
export const HILL = { height: 9, core: 40, alongRadius: 50, acrossRadius: 65 } as const; // m
export const TUNNEL = { halfLength: 57, halfWidth: 6, ceiling: 5.5 } as const; // m

type P2 = { x: number; z: number };
const rot = (v: P2, a: number): P2 => ({ x: v.x * Math.cos(a) - v.z * Math.sin(a), z: v.x * Math.sin(a) + v.z * Math.cos(a) });
const AXIS: P2 = { x: Math.SQRT1_2, z: -Math.SQRT1_2 }; // north-east
const ALPHA = (FIGURE8.halfAngleDeg * Math.PI) / 180;
/** Straight A runs through the tunnel (its north-east end first); straight B goes over the hill. */
export const DIR_A = rot(AXIS, -ALPHA);
export const DIR_B = rot(AXIS, ALPHA);
const ACROSS_A: P2 = { x: -DIR_A.z, z: DIR_A.x };
export const LOOP_RADIUS = FIGURE8.loopOffset * Math.sin(ALPHA);
const STRAIGHT = FIGURE8.loopOffset * Math.cos(ALPHA); // crossing → tangent point
const C = FIGURE8.crossing;

/** Position along straight A (p) and across it (q), crossing at the origin. */
function local(x: number, z: number): { p: number; q: number } {
  const dx = x - C.x;
  const dz = z - C.z;
  return { p: dx * DIR_A.x + dz * DIR_A.z, q: dx * ACROSS_A.x + dz * ACROSS_A.z };
}
const smooth = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
/** 0 at the hill's foot, < 1 on it. */
const hillDistance = (p: number, q: number) => Math.hypot(Math.max(0, Math.abs(p) - HILL.core) / HILL.alongRadius, q / HILL.acrossRadius);
const rawHill = (p: number, q: number) => HILL.height * smooth(1 - hillDistance(p, q));
const inCut = (p: number, q: number) => Math.abs(q) < TUNNEL.halfWidth && Math.abs(p) > TUNNEL.halfLength;
const inTunnelPlan = (p: number, q: number) => Math.abs(q) < TUNNEL.halfWidth && Math.abs(p) <= TUNNEL.halfLength;

/** Height of the open ground surface (the hill, 0 in the cuts; over the tunnel: the hill top). */
export function terrainTop(x: number, z: number): number {
  const { p, q } = local(x, z);
  return inCut(p, q) ? 0 : rawHill(p, q);
}
/** Hill height at local (p, q), ignoring cuts and the tunnel (for meshes). */
export const hillAt = (p: number, q: number): number => rawHill(p, q);
/** World XZ of local (p, q). */
export const worldOf = (p: number, q: number): P2 => ({ x: C.x + DIR_A.x * p + ACROSS_A.x * q, z: C.z + DIR_A.z * p + ACROSS_A.z * q });
/** True when (x, z) is on the hill or within `margin` m of its foot. */
export const onHill = (x: number, z: number, margin = 0): boolean => {
  const { p, q } = local(x, z);
  return Math.hypot(Math.max(0, Math.abs(p) - HILL.core) / (HILL.alongRadius + margin), q / (HILL.acrossRadius + margin)) < 1;
};

export interface RoadPoint { x: number; y: number; z: number; hx: number; hz: number; onA: boolean }

type Segment = { kind: 'line'; len: number; onA: boolean } | { kind: 'arc'; centre: P2 };
/** Centre line, one point every ≤ `step` m, closed (the last point meets the first). Driving order: A north-east, NE loop, B south-west over the hill, SW loop, A back. */
function centreLine(step = 1): RoadPoint[] {
  const loopNE = { x: C.x + AXIS.x * FIGURE8.loopOffset, z: C.z + AXIS.z * FIGURE8.loopOffset };
  const loopSW = { x: C.x - AXIS.x * FIGURE8.loopOffset, z: C.z - AXIS.z * FIGURE8.loopOffset };
  const segments: Segment[] = [
    { kind: 'line', len: STRAIGHT, onA: true },
    { kind: 'arc', centre: loopNE },
    { kind: 'line', len: 2 * STRAIGHT, onA: false },
    { kind: 'arc', centre: loopSW },
    { kind: 'line', len: STRAIGHT, onA: true },
  ];
  const out: RoadPoint[] = [];
  let pos: P2 = { ...C };
  let h: P2 = { ...DIR_A };
  const push = (onA: boolean) => out.push({ x: pos.x, z: pos.z, y: onA ? 0 : terrainTop(pos.x, pos.z), hx: h.x, hz: h.z, onA });
  push(true);
  for (const seg of segments) {
    if (seg.kind === 'line') {
      const n = Math.ceil(seg.len / step);
      const start = pos;
      for (let i = 1; i <= n; i++) {
        pos = { x: start.x + h.x * (seg.len * i) / n, z: start.z + h.z * (seg.len * i) / n };
        push(seg.onA);
      }
    } else {
      const sign = Math.sign(h.x * (seg.centre.z - pos.z) - h.z * (seg.centre.x - pos.x)); // turn toward the centre
      const total = sign * (4 * Math.PI) / 3; // the 240° outer arc of the loop
      const n = Math.ceil((LOOP_RADIUS * Math.abs(total)) / step);
      const [r0, h0] = [{ x: pos.x - seg.centre.x, z: pos.z - seg.centre.z }, h];
      for (let i = 1; i <= n; i++) {
        const r = rot(r0, (total * i) / n);
        pos = { x: seg.centre.x + r.x, z: seg.centre.z + r.z };
        h = rot(h0, (total * i) / n);
        push(false);
      }
    }
  }
  return out;
}
export const ROAD: readonly RoadPoint[] = centreLine();

/** The right-hand lane's centre (traffic keeps right), heights following the road. */
export const LANE: readonly RoadPoint[] = ROAD.map((r) => {
  const [x, z] = [r.x - r.hz * FIGURE8.laneOffset, r.z + r.hx * FIGURE8.laneOffset]; // right of heading (hx, hz) is (−hz, hx)
  return { ...r, x, z, y: r.onA ? 0 : terrainTop(x, z) };
});

/** Distance (m) from (x, z) to the road centre line. */
export function roadDistance(x: number, z: number): number {
  let best = Infinity;
  for (const r of ROAD) best = Math.min(best, (r.x - x) ** 2 + (r.z - z) ** 2);
  return Math.sqrt(best);
}

/** Outward normal of the hill surface at (x, z), from its slope. */
function surfaceNormal(x: number, z: number): Vec3 {
  const e = 0.25;
  const gx = (terrainTop(x + e, z) - terrainTop(x - e, z)) / (2 * e);
  const gz = (terrainTop(x, z + e) - terrainTop(x, z - e)) / (2 * e);
  const n = Math.hypot(gx, 1, gz);
  return vec3(-gx / n, 1 / n, -gz / n);
}

/** Moves a point by `d` m along A (p) and across it (q). */
const shift = (pos: Vec3, dp: number, dq: number): Vec3 => ({ x: pos.x + DIR_A.x * dp + ACROSS_A.x * dq, y: pos.y, z: pos.z + DIR_A.z * dp + ACROSS_A.z * dq });
const along = (sign: number): Vec3 => vec3(DIR_A.x * sign, 0, DIR_A.z * sign);
const across = (sign: number): Vec3 => vec3(ACROSS_A.x * sign, 0, ACROSS_A.z * sign);

/**
 * Pushes a sphere of `r` (the craft) out of the hill, the cut walls, the tunnel portals, walls and
 * ceiling; null when clear. The flat ground (y = 0) is handled by the arena floor.
 */
export function terrainContact(pos: Vec3, r: number): (Contact & { what: 'hill' | 'tunnel' }) | null {
  const { p, q } = local(pos.x, pos.z);
  if (hillDistance(Math.abs(p) > HILL.core ? Math.abs(p) - r : p, Math.max(0, Math.abs(q) - r)) >= 1) return null;
  const { halfLength: L, halfWidth: W, ceiling: T } = TUNNEL;
  const sp = Math.sign(p) || 1;
  const sq = Math.sign(q) || 1;
  // Portal face (rock above the opening), from inside or outside the tunnel.
  if (Math.abs(q) < W && Math.abs(Math.abs(p) - L) < r && pos.y + r > T && pos.y - r < rawHill(sp * L, q)) {
    const outside = Math.abs(p) >= L;
    if (outside || pos.y > T) return { pos: shift(pos, sp * (L + r - Math.abs(p)), 0), normal: along(sp), what: 'tunnel' };
  }
  if (inTunnelPlan(p, q)) {
    const roof = rawHill(p, q);
    if (pos.y < (T + roof) / 2) { // inside the tunnel
      if (pos.y + r > T) return { pos: { ...pos, y: T - r }, normal: vec3(0, -1, 0), what: 'tunnel' };
      if (Math.abs(q) > W - r) return { pos: shift(pos, 0, sq * (W - r) - q), normal: across(-sq), what: 'tunnel' };
      return null;
    }
    if (pos.y - r < roof) return { pos: { ...pos, y: roof + r }, normal: surfaceNormal(pos.x, pos.z), what: 'hill' };
    return null;
  }
  if (inCut(p, q)) { // open cut: floor is the ground, walls on both sides
    if (Math.abs(q) > W - r && pos.y - r < rawHill(p, sq * W)) return { pos: shift(pos, 0, sq * (W - r) - q), normal: across(-sq), what: 'hill' };
    return null;
  }
  const top = terrainTop(pos.x, pos.z);
  if (top > 0 && pos.y - r < top) return { pos: { ...pos, y: top + r }, normal: surfaceNormal(pos.x, pos.z), what: 'hill' };
  return null;
}
