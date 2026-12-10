import { describe, expect, it } from 'vitest';
import { crownGeometry, leafyCrown, mixedShape, treeLayout, type TreeSet } from '../src/render/tree-meshes';
import { aspectOf, ASPECTS } from '../src/render/tree-leaves';
import { CROSS_TREES, FIELD_TREES, GRASS_OBSTACLES } from '../src/physics/obstacles';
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

  it('what you see is what you hit: each crown sits inside its tree’s collision canopy', () => {
    const canopies = GRASS_OBSTACLES.filter((o) => o.kind === 'cylinder' && o.radius > 0.35);
    for (const crown of crowns) {
      for (const box of boxes(crown, crownGeometry(crown.name as 'conifer' | 'broadleaf'))) {
        const [cx, cz] = [(box.min[0] + box.max[0]) / 2, (box.min[2] + box.max[2]) / 2];
        const c = canopies.find((o) => Math.hypot(o.center.x - cx, o.center.z - cz) < 1)!;
        expect(c).toBeDefined();
        if (c.kind !== 'cylinder') continue;
        const reach = Math.max(...[box.min, box.max].flatMap((p) => [Math.abs(p[0] - c.center.x), Math.abs(p[2] - c.center.z)]));
        expect(reach).toBeLessThanOrEqual(c.radius * Math.SQRT2 + 1e-4); // a rotated crown's box corners; the crown itself is round
        expect(box.min[1]).toBeGreaterThanOrEqual(c.center.y - c.halfLength - 1e-4);
        expect(box.max[1]).toBeLessThanOrEqual(c.center.y + c.halfLength + 1e-4);
      }
    }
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
