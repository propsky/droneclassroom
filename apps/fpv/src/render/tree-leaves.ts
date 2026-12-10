import * as THREE from 'three';
import { seeded } from '../physics/obstacles';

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

type V = THREE.Vector3;
const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const inside = (p: V) => Math.hypot(p.x, p.z) <= 1 && p.y >= 0.2 && p.y <= 1;

/** Card corners and texture rectangle; pushed as two triangles. */
interface Card { corners: [V, V, V, V]; uv: [number, number, number, number]; normal: V; shade: number }

function geometry(cards: readonly Card[]): THREE.BufferGeometry {
  const [pos, nor, uv, col]: [number[], number[], number[], number[]] = [[], [], [], []];
  for (const c of cards) {
    const [u0, v0, u1, v1] = c.uv;
    const tex = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    for (const k of [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]) { // both faces, same normal (a double-sided material would light the back as facing away)
      const p = c.corners[k]!;
      pos.push(p.x, p.y, p.z);
      nor.push(c.normal.x, c.normal.y, c.normal.z);
      uv.push(tex[k]![0]!, tex[k]![1]!);
      col.push(c.shade, c.shade, c.shade);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** A shape vector in canopy units (x, y, z all in crown radii) → unit space, where y is divided by the aspect. */
const squash = (w: V, aspect: number) => v(w.x, w.y / aspect, w.z);

/** Oak leaves (Leaf Set 016: 3 × 2 single leaves) over the broadleaf blobs, facing out at random turns. */
export function broadleafCards(blobs: readonly [number, number, number, number, number][], aspect: number): THREE.BufferGeometry {
  const rand = seeded(5150 + aspect * 10);
  const size = 0.26; // crown radii
  const count = Math.round(200 * Math.sqrt(aspect));
  const cards: Card[] = [];
  for (let tries = 0; cards.length < count && tries < count * 4; tries++) {
    const [x, y, z, w, h] = blobs[Math.floor(rand() * blobs.length)]!;
    const d = v(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1);
    if (d.lengthSq() > 1 || d.lengthSq() < 1e-4) continue;
    d.normalize();
    const out1 = 1 + rand() * 0.14; // some leaves stand out from the crown: a ragged edge, not a smooth blob
    const centre = v(x + d.x * w * out1, y + d.y * h * out1, z + d.z * w * out1);
    const out = v(d.x / w, d.y / h, d.z / w).normalize(); // outward in unit space
    const across = v().crossVectors(v(0, 1, 0), out);
    if (across.lengthSq() < 1e-6) across.set(1, 0, 0);
    across.normalize();
    const along = v().crossVectors(out, across).normalize();
    const turn = rand() * Math.PI * 2;
    const a = across.clone().multiplyScalar(Math.cos(turn)).addScaledVector(along, Math.sin(turn)).multiplyScalar(size / 2);
    const b = along.clone().multiplyScalar(Math.cos(turn)).addScaledVector(across, -Math.sin(turn)).multiplyScalar(size / 2);
    const [ea, eb] = [squash(a, aspect), squash(b, aspect)];
    const corners: [V, V, V, V] = [centre.clone().sub(ea).sub(eb), centre.clone().add(ea).sub(eb), centre.clone().add(ea).add(eb), centre.clone().sub(ea).add(eb)];
    if (!corners.every(inside)) continue;
    const cell = Math.floor(rand() * 6);
    const [col, row] = [cell % 3, Math.floor(cell / 3)];
    cards.push({
      corners,
      uv: [col / 3, row / 2, (col + 1) / 3, (row + 1) / 2],
      normal: v(out.x, out.y + 0.6, out.z).normalize(),
      shade: 0.62 + 0.3 * ((centre.y - 0.2) / 0.8) + rand() * 0.08,
    });
  }
  return geometry(cards);
}

/** Spruce sprays (Leaf Set 019) in the atlas: u0, v0, u1, v1 (v up); the stem end is at u1. */
const SPRAYS: readonly [number, number, number, number][] = [[0.05, 0.31, 0.98, 0.66], [0.03, 0.02, 0.99, 0.27], [0.28, 0.78, 0.73, 0.95]];

/** Spruce branches: tiers of drooping sprays from the trunk out to a cone, each a crossed pair tilted ±35° so it shows from the side. */
export function coniferCards(aspect: number): THREE.BufferGeometry {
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
      const dir = v(Math.cos(phi), 0, Math.sin(phi));
      const side = v(-dir.z, 0, dir.x);
      const [u0, v0, u1, v1] = SPRAYS[Math.floor(rand() * 2)]!; // the two long sprays
      for (const tilt of [0.6, -0.6]) { // ≈ ±35° about the branch
        let length = (reach - 0.05) * (0.85 + rand() * 0.15);
        for (let shrink = 0; shrink < 6; shrink++, length *= 0.85) {
          const width = squash(side.clone().multiplyScalar(Math.cos(tilt)).add(v(0, Math.sin(tilt), 0)).multiplyScalar(length * 0.22), aspect);
          const base = v(dir.x * 0.05, y, dir.z * 0.05);
          const tip = v(dir.x * (0.05 + length), y - (0.18 * length) / aspect, dir.z * (0.05 + length));
          const corners: [V, V, V, V] = [tip.clone().sub(width), base.clone().sub(width), base.clone().add(width), tip.clone().add(width)];
          if (!corners.every(inside)) continue;
          cards.push({
            corners,
            uv: [u0, v0, u1, v1], // corner 0 (tip) at u0, corners 1–2 (base, at the trunk) at u1
            normal: v(dir.x, 0.8, dir.z).normalize(),
            shade: 0.6 + 0.35 * ((y - 0.2) / 0.8) + rand() * 0.06,
          });
          break;
        }
      }
    }
  }
  return geometry(cards);
}
