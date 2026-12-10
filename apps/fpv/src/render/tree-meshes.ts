import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Tree } from '../physics/obstacles';
import { loadMaps, TEXTURES } from './texture-assets';
import { aspectOf, ASPECTS, broadleafCards, coniferCards, type Aspect } from './tree-leaves';

/**
 * Low-poly trees drawn as instances (a few draw calls for all of them). A crown is built in unit
 * space — radius ≤ 1 across, height 0–1 — and each tree scales it by (canopy, height, canopy), so the
 * crown stays inside the collision canopy (radius `canopy`, from 0.2 × height to the top).
 */
export type TreeShape = 'conifer' | 'broadleaf';

/** Repeatable 0–1 noise from two numbers. */
const hash01 = (a: number, b: number): number => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

/** Half conifers, half broadleaf, picked from the position so a tree always keeps its kind. */
export const mixedShape = (t: Tree): TreeShape => (hash01(t.x, t.z) < 0.5 ? 'conifer' : 'broadleaf');

/** Trunk top as a fraction of the tree's height (the broadleaf trunk reaches into its crown). */
const TRUNK_TOP: Record<TreeShape, number> = { conifer: 0.3, broadleaf: 0.5 };

/** Vertex shade 0.55 (bottom) – 1 (top) over [lo, hi]: crowns darken underneath (multiplies the instance colour). */
function shaded(g: THREE.BufferGeometry, lo: number, hi: number): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  const pos = flat.getAttribute('position');
  const c: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const v = 0.55 + 0.45 * Math.min(1, Math.max(0, (pos.getY(i) - lo) / (hi - lo)));
    c.push(v, v, v);
  }
  flat.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return flat;
}

/** Pulls each vertex in by up to `amount` of its distance from the axis; the same position moves the same way, so seams stay closed. */
function roughen(g: THREE.BufferGeometry, amount: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const k = 1 - amount * hash01(Math.round(x * 1000) + y * 7.1, Math.round(z * 1000) - y * 3.3);
    pos.setXYZ(i, x * k, y, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** Four stacked, rough cone tiers from 0.2 to 1 (a spruce / pine). */
function coniferCrown(): THREE.BufferGeometry {
  const tiers = [0, 1, 2, 3].map((k) => {
    const [base, tall, radius] = [0.2 + k * 0.18, 0.34 - k * 0.03, 1 - k * 0.2];
    const g = new THREE.ConeGeometry(radius, tall, 9, 1);
    g.rotateY(k * 0.7);
    g.translate(0, base + tall / 2, 0);
    return shaded(g, base, base + tall);
  });
  return roughen(mergeGeometries(tiers), 0.12);
}

/** Broadleaf crown blobs: centre x, y, z, half width, half height (unit space). */
const BLOBS: readonly [number, number, number, number, number][] = [
  [0, 0.62, 0, 0.78, 0.3],
  [0.42, 0.5, 0.15, 0.55, 0.2],
  [-0.3, 0.48, 0.35, 0.53, 0.2],
  [-0.15, 0.55, -0.4, 0.55, 0.22],
  [0.05, 0.85, 0.05, 0.55, 0.15],
  [0.1, 0.33, -0.05, 0.6, 0.1],
];

/** Overlapping rough blobs from ~0.23 to 1 (an oak / poplar when tall). */
function broadleafCrown(): THREE.BufferGeometry {
  const parts = BLOBS.map(([x, y, z, w, h]) => {
    const g = new THREE.IcosahedronGeometry(1, 1);
    g.scale(w, h, w);
    g.translate(x, y, z);
    return shaded(g, 0.23, 1);
  });
  return roughen(mergeGeometries(parts), 0.1);
}

const CROWN: Record<TreeShape, THREE.BufferGeometry> = { conifer: coniferCrown(), broadleaf: broadleafCrown() };
const TRUNK = new THREE.CylinderGeometry(0.75, 1, 1, 7, 1, true).translate(0, 0.5, 0);
const crownMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
const trunkMat = new THREE.MeshLambertMaterial({ color: '#6b4a2b', side: THREE.DoubleSide });

/**
 * 'plain': faceted crowns in each tree's own colour (the coloured landmarks, the far ring).
 * 'leafy': a darker, slimmer crown as the shade inside, wrapped in photo leaf cards (oak / spruce).
 */
export type TreeLook = 'plain' | 'leafy';

const CORE: Record<TreeShape, number> = { conifer: 0.6, broadleaf: 0.9 }; // the shade inside, as a share of the crown's radius
const leafyCache = new Map<string, THREE.BufferGeometry>();

/** A leafy crown for trees about `aspect` (height ÷ canopy) tall: group 0 the core, group 1 the leaf cards. */
export function leafyCrown(kind: TreeShape, aspect: Aspect): THREE.BufferGeometry {
  const key = `${kind}:${aspect}`;
  let g = leafyCache.get(key);
  if (!g) {
    const core = CROWN[kind].clone().scale(CORE[kind], 1, CORE[kind]);
    const cards = kind === 'conifer' ? coniferCards(aspect) : broadleafCards(BLOBS, aspect);
    g = mergeGeometries([core, cards], true);
    leafyCache.set(key, g);
  }
  return g;
}

let leafMats: [THREE.Material, Record<TreeShape, THREE.Material>] | null = null;
/** Core and leaf-card materials, made (and the leaf images loaded) on first use; cards stay hidden until their images arrive. */
function leafyMaterials(): [THREE.Material, Record<TreeShape, THREE.Material>] {
  if (leafMats) return leafMats;
  const core = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, color: '#3d6428' }); // dark: gaps between leaves read as shade
  const leaves = (maps: { color: string; opacity: string }) => {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, alphaTest: 0.5, visible: false }); // cards carry both faces
    loadMaps(maps.color, [maps.opacity], (color, opacity) => {
      mat.map = color;
      mat.alphaMap = opacity!;
      mat.visible = true;
      mat.needsUpdate = true;
    });
    return mat;
  };
  leafMats = [core, { conifer: leaves(TEXTURES.spruce), broadleaf: leaves(TEXTURES.oak) }];
  return leafMats;
}

/** Leafy trees keep their hue but lighten (the leaf photo is already green), each a little different. */
function leafTint(t: Tree, out: THREE.Color): THREE.Color {
  const hsl = out.set(t.color).getHSL({ h: 0, s: 0, l: 0 });
  return out.setHSL(hsl.h, hsl.s * 0.6, 0.72 + 0.2 * hash01(t.x * 3, t.z * 3));
}

/** Trunks (one mesh) and crowns (one mesh per shape, and per aspect when leafy), coloured per tree; `shape` picks each tree's kind. */
export function buildTrees(trees: readonly Tree[], shape: (t: Tree) => TreeShape = mixedShape, look: TreeLook = 'plain'): THREE.Group {
  const group = new THREE.Group();
  const m = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const at = new THREE.Vector3();
  const size = new THREE.Vector3();
  const color = new THREE.Color();
  const place = (t: Tree) => {
    turn.setFromAxisAngle(up, hash01(t.z, t.x) * Math.PI * 2);
    at.set(t.x, 0, t.z);
  };
  const trunks = new THREE.InstancedMesh(TRUNK, trunkMat, trees.length);
  trees.forEach((t, i) => {
    place(t);
    const r = Math.min(0.35, 0.2 + t.height * 0.004); // within the 0.35 m collision trunk
    trunks.setMatrixAt(i, m.compose(at, turn, size.set(r, t.height * TRUNK_TOP[shape(t)], r)));
  });
  trunks.name = 'trunks';
  group.add(trunks);
  type CrownSet = { kind: TreeShape; aspect: Aspect | null; mine: Tree[] };
  const sets = (['conifer', 'broadleaf'] as const).flatMap((kind): CrownSet[] => (look === 'plain'
    ? [{ kind, aspect: null, mine: trees.filter((t) => shape(t) === kind) }]
    : ASPECTS.map((aspect) => ({ kind, aspect, mine: trees.filter((t) => shape(t) === kind && aspectOf(t.height, t.canopy) === aspect) }))));
  for (const { kind, aspect, mine } of sets) {
    if (mine.length === 0) continue;
    const [geometry, material] = aspect === null ? [CROWN[kind], crownMat] : [leafyCrown(kind, aspect), [leafyMaterials()[0], leafyMaterials()[1][kind]]];
    const crowns = new THREE.InstancedMesh(geometry, material, mine.length);
    mine.forEach((t, i) => {
      place(t);
      crowns.setMatrixAt(i, m.compose(at, turn, size.set(t.canopy, t.height, t.canopy)));
      crowns.setColorAt(i, aspect === null ? color.set(t.color) : leafTint(t, color));
    });
    crowns.name = kind;
    crowns.userData.aspect = aspect;
    group.add(crowns);
  }
  return group;
}
