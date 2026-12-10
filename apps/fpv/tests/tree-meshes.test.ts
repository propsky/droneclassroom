import { describe, expect, it } from 'vitest';
import { crownGeometry, leafyCrown, mixedShape, treeLayout, type TreeSet } from '../src/render/tree-meshes';
import { aspectOf, ASPECTS } from '../src/render/tree-leaves';
import { Matrix, Vector3 } from '@babylonjs/core';
import { CROSS_TREES, FIELD_TREES, GRASS_OBSTACLES } from '../src/physics/obstacles';
import { BLOBS, CONIFER_TIERS, coniferOutline, CROWN_LEAN } from '../src/physics/tree-shape';
import { contact } from '../src/physics/obstacle-collision';
import { vec3 } from '../src/math/vec3';
import type { Geo } from '../src/render/bjs';

interface Box { min: [number, number, number]; max: [number, number, number] }

/** 一組實例裡每棵樹的世界座標外框（矩陣版面同 Three.js elements：x' = x·m0 + y·m4 + z·m8 + m12）。 */
function boxes(set: TreeSet, g: Geo): Box[] {
  const out: Box[] = [];
  const p = g.positions;
  for (let t = 0; t < set.matrices.length / 16; t++) {
    const m = set.matrices.subarray(t * 16, t * 16 + 16);
    const box: Box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    for (let i = 0; i < p.length; i += 3) {
      const [x, y, z] = [p[i]!, p[i + 1]!, p[i + 2]!];
      for (let k = 0; k < 3; k++) {
        const v = x * m[k]! + y * m[4 + k]! + z * m[8 + k]! + m[12 + k]!;
        box.min[k] = Math.min(box.min[k]!, v);
        box.max[k] = Math.max(box.max[k]!, v);
      }
    }
    out.push(box);
  }
  return out;
}

const count = (s: TreeSet) => s.matrices.length / 16;

/** 輪廓在高度 y 的最大半徑（軸上那條邊不算）。 */
function radiusAt(outline: readonly (readonly [number, number])[], y: number): number {
  let r = 0;
  for (let i = 0; i < outline.length; i++) {
    const [r0, h0] = outline[i]!;
    const [r1, h1] = outline[(i + 1) % outline.length]!;
    if (y < Math.min(h0, h1) - 1e-9 || y > Math.max(h0, h1) + 1e-9) continue;
    r = Math.max(r, h1 === h0 ? Math.max(r0, r1) : r0 + ((y - h0) / (h1 - h0)) * (r1 - r0));
  }
  return r;
}

describe('trees as drawn', () => {
  const sets = treeLayout(FIELD_TREES);
  const crowns = sets.filter((s) => s.name !== 'trunks');

  it('every field tree gets a trunk and one crown; both kinds appear', () => {
    const trunks = sets.find((o) => o.name === 'trunks')!;
    expect(count(trunks)).toBe(FIELD_TREES.length);
    expect(crowns.map((c) => c.name).sort()).toEqual(['broadleaf', 'conifer']);
    expect(crowns.reduce((n, c) => n + count(c), 0)).toBe(FIELD_TREES.length);
    const conifers = FIELD_TREES.filter((t) => mixedShape(t) === 'conifer').length;
    expect(conifers / FIELD_TREES.length).toBeGreaterThan(0.25);
    expect(conifers / FIELD_TREES.length).toBeLessThan(0.75);
  });

  it('what you see is what you hit: plain conifer crowns fill their collision outline', () => {
    const outline = coniferOutline('plain');
    const p = crownGeometry('conifer').positions;
    for (let i = 0; i < p.length; i += 3) {
      expect(Math.hypot(p[i]!, p[i + 2]!)).toBeLessThanOrEqual(radiusAt(outline, p[i + 1]!) + 1e-4); // 沒有枝葉伸出碰撞體（不算 CROWN_LEAN）
    }
    // 碰撞體也不比畫出來的寬：每一層的底緣都真的畫到那麼寬
    for (const [base, , radius] of CONIFER_TIERS) {
      let widest = 0;
      for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i + 1]! - base) < 1e-6) widest = Math.max(widest, Math.hypot(p[i]!, p[i + 2]!));
      expect(widest).toBeGreaterThan(radius * CROWN_LEAN * 0.97);
    }
  });

  it('what you see is what you hit: broadleaf crowns are their blobs', () => {
    const p = crownGeometry('broadleaf').positions;
    for (let i = 0; i < p.length; i += 3) {
      const s = Math.min(...BLOBS.map(([x, y, z, w, h]) => Math.hypot((p[i]! - x) / w, (p[i + 1]! - y) / h, (p[i + 2]! - z) / w)));
      expect(s).toBeLessThanOrEqual(1.002); // 每個頂點都在某一團裡（粗糙化往樹幹縮，偏離中心的團會差一點點）
    }
  });

  it('broadleaf colliders turn with the drawn tree', () => {
    const set = treeLayout(FIELD_TREES, mixedShape, 'leafy').find((o) => o.name === 'broadleaf')!;
    for (let i = 0; i < count(set); i++) {
      const t = set.trees[i]!;
      const m = Matrix.FromArray(set.matrices, i * 16);
      const blobs = GRASS_OBSTACLES.filter((o) => o.kind === 'ellipsoid' && Math.hypot(o.center.x - t.x, o.center.z - t.z) < 2 * t.canopy);
      for (const [x, y, z] of BLOBS) {
        const w = Vector3.TransformCoordinates(new Vector3(x, y, z), m);
        expect(blobs.some((o) => o.kind === 'ellipsoid' && Math.hypot(o.center.x - w.x, o.center.y - w.y, o.center.z - w.z) < 1e-4)).toBe(true);
      }
    }
  });

  it('passing beside the narrow top of a cone tree is not a hit; flying into it is', () => {
    const grey = CROSS_TREES[0]!; // 12 m 高、樹冠半徑 3.5 m 的灰色針葉樹
    const near = GRASS_OBSTACLES.filter((o) => Math.hypot((o.kind === 'lathe' ? o.base : o.center).x - grey.x, (o.kind === 'lathe' ? o.base : o.center).z - grey.z) < 0.1);
    const hits = (x: number, y: number) => near.some((o) => contact(vec3(grey.x + x, y, grey.z), 0.11, o));
    expect(hits(2.5, 10.5)).toBe(false); // 以前整根圓柱半徑 3.5 m，這裡就算撞到
    expect(hits(0.5, 10.5)).toBe(true);
    expect(hits(3.0, 2.6)).toBe(true); // 最下層最寬
    expect(hits(3.6, 2.6)).toBe(false);
    expect(hits(0.2, 1)).toBe(true); // 樹幹
  });

  it('the crown geometry stays within the unit cylinder (radius 1, 0.2–1 high)', () => {
    for (const kind of ['conifer', 'broadleaf'] as const) {
      const p = crownGeometry(kind).positions;
      for (let i = 0; i < p.length; i += 3) {
        expect(Math.hypot(p[i]!, p[i + 2]!)).toBeLessThanOrEqual(1 + 1e-6);
        expect(p[i + 1]!).toBeGreaterThanOrEqual(0.2 - 1e-6);
        expect(p[i + 1]!).toBeLessThanOrEqual(1 + 1e-6);
      }
    }
  });

  it('the coloured cross trees can all be drawn as conifers', () => {
    expect(treeLayout(CROSS_TREES, () => 'conifer').map((o) => o.name)).toEqual(['trunks', 'conifer']);
  });
});

describe('leafy trees', () => {
  it('trees use the leaf layout made for the nearest height ÷ canopy', () => {
    expect(aspectOf(10, 3)).toBe(3.5);
    expect(aspectOf(20, 3)).toBe(7);
    expect(aspectOf(60, 3)).toBe(14);
    const used = new Set(FIELD_TREES.map((t) => aspectOf(t.height, t.canopy)));
    expect(used.size).toBeGreaterThan(1);
  });

  for (const kind of ['conifer', 'broadleaf'] as const) for (const aspect of ASPECTS) {
    it(`${kind} ×${aspect}: core and leaf cards stay inside the collision canopy; leaves are not stretched`, () => {
      const g = leafyCrown(kind, aspect);
      expect(g.groups!.map((x) => x.materialIndex)).toEqual([0, 1]);
      const cards = g.groups![1]!;
      expect(cards.count / 12).toBeGreaterThan(80); // leaf cards (two triangles a face, both faces)
      const p = g.positions;
      for (let i = 0; i < p.length; i += 3) {
        expect(Math.hypot(p[i]!, p[i + 2]!)).toBeLessThanOrEqual(1 + 1e-6);
        expect(p[i + 1]!).toBeGreaterThanOrEqual(0.2 - 1e-6);
        expect(p[i + 1]!).toBeLessThanOrEqual(1 + 1e-6);
        if (kind === 'conifer') expect(Math.hypot(p[i]!, p[i + 2]!)).toBeLessThanOrEqual(radiusAt(coniferOutline('leafy'), p[i + 1]!) * 1.05 + 1e-6); // 枝條不超出錐形碰撞體太多
      }
      // a tree of exactly this aspect: each card's two sides in metres (x, z × canopy; y × height)
      const world = (corner: number): [number, number, number] => {
        const v = g.indices[corner]! * 3;
        return [p[v]!, p[v + 1]! * aspect, p[v + 2]!];
      };
      const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
      const ratios: number[] = [];
      for (let i = cards.start; i < cards.start + cards.count; i += 12) {
        const [a, b, c] = [world(i), world(i + 1), world(i + 2)];
        const [ab, bc] = [dist(a, b), dist(b, c)];
        ratios.push(Math.max(ab, bc) / Math.min(ab, bc));
      }
      ratios.sort((x, y) => x - y);
      const median = ratios[Math.floor(ratios.length / 2)]!;
      expect(median).toBeLessThan(kind === 'conifer' ? 3.5 : 1.3); // a spray is long and narrow; a leaf card about square
    });
  }

  it('field trees drawn leafy keep one crown each', () => {
    const crowns = treeLayout(FIELD_TREES, undefined, 'leafy').filter((o) => o.name !== 'trunks');
    expect(crowns.reduce((n, c) => n + count(c), 0)).toBe(FIELD_TREES.length);
  });
});
