import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildTrees, leafyCrown, mixedShape } from '../src/render/tree-meshes';
import { aspectOf, ASPECTS } from '../src/render/tree-leaves';
import { CROSS_TREES, FIELD_TREES, GRASS_OBSTACLES } from '../src/physics/obstacles';

/** World-space box of every instance of `mesh`. */
function boxes(mesh: THREE.InstancedMesh): THREE.Box3[] {
  mesh.geometry.computeBoundingBox();
  const m = new THREE.Matrix4();
  return Array.from({ length: mesh.count }, (_, i) => {
    mesh.getMatrixAt(i, m);
    return mesh.geometry.boundingBox!.clone().applyMatrix4(m);
  });
}

describe('trees as drawn', () => {
  const group = buildTrees(FIELD_TREES);
  const meshes = group.children as THREE.InstancedMesh[];

  it('every field tree gets a trunk and one crown; both kinds appear', () => {
    const trunks = meshes.find((o) => o.name === 'trunks')!;
    expect(trunks.count).toBe(FIELD_TREES.length);
    const crowns = meshes.filter((o) => o.name !== 'trunks');
    expect(crowns.map((c) => c.name).sort()).toEqual(['broadleaf', 'conifer']);
    expect(crowns.reduce((n, c) => n + c.count, 0)).toBe(FIELD_TREES.length);
    const conifers = FIELD_TREES.filter((t) => mixedShape(t) === 'conifer').length;
    expect(conifers / FIELD_TREES.length).toBeGreaterThan(0.25);
    expect(conifers / FIELD_TREES.length).toBeLessThan(0.75);
  });

  it('what you see is what you hit: each crown sits inside its tree’s collision canopy', () => {
    const canopies = GRASS_OBSTACLES.filter((o) => o.kind === 'cylinder' && o.radius > 0.35);
    for (const crown of meshes.filter((o) => o.name !== 'trunks')) {
      for (const box of boxes(crown)) {
        const centre = box.getCenter(new THREE.Vector3());
        const c = canopies.find((o) => Math.hypot(o.center.x - centre.x, o.center.z - centre.z) < 1)!;
        expect(c).toBeDefined();
        if (c.kind !== 'cylinder') continue;
        const reach = Math.max(...[box.min, box.max].flatMap((p) => [Math.abs(p.x - c.center.x), Math.abs(p.z - c.center.z)]));
        expect(reach).toBeLessThanOrEqual(c.radius * Math.SQRT2 + 1e-4); // a rotated crown's box corners; the crown itself is round
        expect(box.min.y).toBeGreaterThanOrEqual(c.center.y - c.halfLength - 1e-4);
        expect(box.max.y).toBeLessThanOrEqual(c.center.y + c.halfLength + 1e-4);
      }
    }
  });

  it('the crown geometry stays within the unit cylinder (radius 1, 0.2–1 high)', () => {
    for (const crown of meshes.filter((o) => o.name !== 'trunks')) {
      const pos = crown.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        expect(Math.hypot(pos.getX(i), pos.getZ(i))).toBeLessThanOrEqual(1 + 1e-6);
        expect(pos.getY(i)).toBeGreaterThanOrEqual(0.2 - 1e-6);
        expect(pos.getY(i)).toBeLessThanOrEqual(1 + 1e-6);
      }
    }
  });

  it('the coloured cross trees can all be drawn as conifers', () => {
    const cross = buildTrees(CROSS_TREES, () => 'conifer').children.map((o) => o.name);
    expect(cross).toEqual(['trunks', 'conifer']);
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
      expect(g.groups.map((x) => x.materialIndex)).toEqual([0, 1]);
      const cards = g.groups[1]!;
      expect(cards.count / 12).toBeGreaterThan(80); // leaf cards (two triangles a face, both faces)
      const pos = g.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        expect(Math.hypot(pos.getX(i), pos.getZ(i))).toBeLessThanOrEqual(1 + 1e-6);
        expect(pos.getY(i)).toBeGreaterThanOrEqual(0.2 - 1e-6);
        expect(pos.getY(i)).toBeLessThanOrEqual(1 + 1e-6);
      }
      // a tree of exactly this aspect: each card's two sides in metres (x, z × canopy; y × height)
      const world = (i: number) => new THREE.Vector3(pos.getX(i), pos.getY(i) * aspect, pos.getZ(i));
      const ratios: number[] = [];
      for (let i = cards.start; i < cards.start + cards.count; i += 12) {
        const [a, b, c] = [world(i), world(i + 1), world(i + 2)];
        const [ab, bc] = [a.distanceTo(b), b.distanceTo(c)];
        ratios.push(Math.max(ab, bc) / Math.min(ab, bc));
      }
      ratios.sort((x, y) => x - y);
      const median = ratios[Math.floor(ratios.length / 2)]!;
      expect(median).toBeLessThan(kind === 'conifer' ? 3.5 : 1.3); // a spray is long and narrow; a leaf card about square
    });
  }

  it('field trees drawn leafy keep one crown each', () => {
    const crowns = buildTrees(FIELD_TREES, undefined, 'leafy').children.filter((o) => o.name !== 'trunks') as THREE.InstancedMesh[];
    expect(crowns.reduce((n, c) => n + c.count, 0)).toBe(FIELD_TREES.length);
  });
});

