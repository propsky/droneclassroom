import { seeded } from '../physics/obstacles';
import { add, cross, length, normalize, scale, sub, vec3, type Vec3 } from '../math/vec3';
import type { Geo } from './bjs';

/**
 * Leaf cards around a tree crown, in the crowns' unit space (radius ≤ 1 across, 0.2–1 high; each tree
 * scales it by (canopy, height, canopy)). Cards are shaped for a crown `aspect` = height ÷ canopy, so after
 * that stretch a leaf is about as wide as it is long; trees use the nearest of `ASPECTS`.
 */
export const ASPECTS = [3.5, 7, 14] as const;
export type Aspect = (typeof ASPECTS)[number];

/** The `ASPECTS` entry nearest (in ratio) to height ÷ canopy. */
export const aspectOf = (height: number, canopy: number): Aspect =>
  ASPECTS.reduce((best, a) => (Math.abs(Math.log(height / canopy / a)) < Math.abs(Math.log(height / canopy / best)) ? a : best));

type V = Vec3;
const inside = (p: V) => Math.hypot(p.x, p.z) <= 1 && p.y >= 0.2 && p.y <= 1;

/** Card corners and texture rectangle; pushed as two triangles. */
interface Card { corners: [V, V, V, V]; uv: [number, number, number, number]; normal: V; shade: number }

/** 每張卡片兩面（同一個法向量：雙面材質會把背面當成背光）；每面兩個三角形、不共用頂點，每 12 個索引一張卡。 */
function geometry(cards: readonly Card[]): Geo {
  const g: Geo = { positions: [], normals: [], uvs: [], colors: [], indices: [] };
  for (const c of cards) {
    const [u0, v0, u1, v1] = c.uv;
    const tex = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    for (const k of [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]) {
      const p = c.corners[k]!;
      g.indices.push(g.positions.length / 3);
      g.positions.push(p.x, p.y, p.z);
      g.normals!.push(c.normal.x, c.normal.y, c.normal.z);
      g.uvs!.push(tex[k]![0]!, tex[k]![1]!);
      g.colors!.push(c.shade, c.shade, c.shade, 1);
    }
  }
  return g;
}

/** A shape vector in canopy units (x, y, z all in crown radii) → unit space, where y is divided by the aspect. */
const squash = (w: V, aspect: number) => vec3(w.x, w.y / aspect, w.z);

/** Oak leaves (Leaf Set 016: 3 × 2 single leaves) over the broadleaf blobs, facing out at random turns. */
export function broadleafCards(blobs: readonly (readonly [number, number, number, number, number])[], aspect: number): Geo {
  const rand = seeded(5150 + aspect * 10);
  const size = 0.26; // crown radii
  const count = Math.round(200 * Math.sqrt(aspect));
  const cards: Card[] = [];
  for (let tries = 0; cards.length < count && tries < count * 4; tries++) {
    const [x, y, z, w, h] = blobs[Math.floor(rand() * blobs.length)]!;
    let d = vec3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1);
    const l2 = d.x * d.x + d.y * d.y + d.z * d.z;
    if (l2 > 1 || l2 < 1e-4) continue;
    d = normalize(d);
    const out1 = 1 + rand() * 0.14; // some leaves stand out from the crown: a ragged edge, not a smooth blob
    const centre = vec3(x + d.x * w * out1, y + d.y * h * out1, z + d.z * w * out1);
    const out = normalize(vec3(d.x / w, d.y / h, d.z / w)); // outward in unit space
    let across = cross(vec3(0, 1, 0), out);
    if (length(across) < 1e-3) across = vec3(1, 0, 0);
    across = normalize(across);
    const along = normalize(cross(out, across));
    const turn = rand() * Math.PI * 2;
    const a = scale(add(scale(across, Math.cos(turn)), scale(along, Math.sin(turn))), size / 2);
    const b = scale(add(scale(along, Math.cos(turn)), scale(across, -Math.sin(turn))), size / 2);
    const [ea, eb] = [squash(a, aspect), squash(b, aspect)];
    const corners: [V, V, V, V] = [sub(sub(centre, ea), eb), sub(add(centre, ea), eb), add(add(centre, ea), eb), add(sub(centre, ea), eb)];
    if (!corners.every(inside)) continue;
    const cell = Math.floor(rand() * 6);
    const [col, row] = [cell % 3, Math.floor(cell / 3)];
    cards.push({
      corners,
      uv: [col / 3, row / 2, (col + 1) / 3, (row + 1) / 2],
      normal: normalize(vec3(out.x, out.y + 0.6, out.z)),
      shade: 0.62 + 0.3 * ((centre.y - 0.2) / 0.8) + rand() * 0.08,
    });
  }
  return geometry(cards);
}

/** Spruce sprays (Leaf Set 019) in the atlas: u0, v0, u1, v1 (v up); the stem end is at u1. */
const SPRAYS: readonly [number, number, number, number][] = [[0.05, 0.31, 0.98, 0.66], [0.03, 0.02, 0.99, 0.27], [0.28, 0.78, 0.73, 0.95]];

/** Spruce branches: tiers of drooping sprays from the trunk out to a cone, each a crossed pair tilted ±35° so it shows from the side. */
export function coniferCards(aspect: number): Geo {
  const rand = seeded(1910 + aspect * 10);
  const cards: Card[] = [];
  const [lo, hi] = [0.2 + 0.35 / aspect, 0.97 - 0.08 / aspect];
  const tiers = Math.round(2.3 * aspect);
  for (let k = 0; k < tiers; k++) {
    const y = lo + ((hi - lo) * k) / Math.max(1, tiers - 1);
    const reach = 1 - ((y - 0.2) / 0.8) * 0.92; // the cone's radius at this height
    const branches = 7;
    for (let j = 0; j < branches; j++) {
      const phi = ((j + rand() * 0.6 + k * 0.5) / branches) * Math.PI * 2;
      const dir = vec3(Math.cos(phi), 0, Math.sin(phi));
      const side = vec3(-dir.z, 0, dir.x);
      const [u0, v0, u1, v1] = SPRAYS[Math.floor(rand() * 2)]!; // the two long sprays
      for (const tilt of [0.6, -0.6]) { // ≈ ±35° about the branch
        let len = (reach - 0.05) * (0.85 + rand() * 0.15);
        for (let shrink = 0; shrink < 6; shrink++, len *= 0.85) {
          const width = squash(scale(add(scale(side, Math.cos(tilt)), vec3(0, Math.sin(tilt), 0)), len * 0.22), aspect);
          const base = vec3(dir.x * 0.05, y, dir.z * 0.05);
          const tip = vec3(dir.x * (0.05 + len), y - (0.18 * len) / aspect, dir.z * (0.05 + len));
          const corners: [V, V, V, V] = [sub(tip, width), sub(base, width), add(base, width), add(tip, width)];
          if (!corners.every(inside)) continue;
          cards.push({
            corners,
            uv: [u0, v0, u1, v1], // corner 0 (tip) at u0, corners 1–2 (base, at the trunk) at u1
            normal: normalize(vec3(dir.x, 0.8, dir.z)),
            shade: 0.6 + 0.35 * ((y - 0.2) / 0.8) + rand() * 0.06,
          });
          break;
        }
      }
    }
  }
  return geometry(cards);
}
