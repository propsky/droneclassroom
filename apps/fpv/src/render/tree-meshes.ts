import { Color3, Matrix, Mesh, MultiMaterial, PBRMaterial, Quaternion, TransformNode, Vector3, VertexData, CreateCylinderVertexData, type Material, type Scene } from '@babylonjs/core';
import type { Tree } from '../physics/obstacles';
import { cloneGeo, flatShaded, fromVertexData, hsl, linear, lit, mapPositions, merge, computeNormals, toHsl, toMesh, type Geo } from './bjs';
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
function shaded(g: Geo, lo: number, hi: number): Geo {
  g.colors = [];
  for (let i = 1; i < g.positions.length; i += 3) {
    const v = 0.55 + 0.45 * Math.min(1, Math.max(0, (g.positions[i]! - lo) / (hi - lo)));
    g.colors.push(v, v, v, 1);
  }
  return g;
}

/** Pulls each vertex in by up to `amount` of its distance from the axis; the same position moves the same way, so seams stay closed. */
function roughen(g: Geo, amount: number): Geo {
  return mapPositions(g, (x, y, z) => {
    const k = 1 - amount * hash01(Math.round(x * 1000) + y * 7.1, Math.round(z * 1000) - y * 3.3);
    return [x * k, y, z * k];
  });
}

const rotY = (g: Geo, a: number) => mapPositions(g, (x, y, z) => [x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a)]);

/** Four stacked, rough cone tiers from 0.2 to 1 (a spruce / pine). */
function coniferCrown(): Geo {
  const tiers = [0, 1, 2, 3].map((k) => {
    const [base, tall, radius] = [0.2 + k * 0.18, 0.34 - k * 0.03, 1 - k * 0.2];
    const g = fromVertexData(VertexData.CreateCylinder({ height: tall, diameterTop: 0, diameterBottom: 2 * radius, tessellation: 9, subdivisions: 1 }));
    rotY(g, k * 0.7);
    mapPositions(g, (x, y, z) => [x, y + base + tall / 2, z]);
    return shaded(g, base, base + tall);
  });
  return flatShaded(roughen(merge(tiers), 0.12));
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
function broadleafCrown(): Geo {
  const parts = BLOBS.map(([x, y, z, w, h]) => {
    const g = fromVertexData(VertexData.CreateIcoSphere({ radius: 1, subdivisions: 2, flat: false }));
    mapPositions(g, (px, py, pz) => [px * w + x, py * h + y, pz * w + z]);
    return shaded(g, 0.23, 1);
  });
  return flatShaded(roughen(merge(parts), 0.1));
}

let crowns: Record<TreeShape, Geo> | null = null;
/** 兩種樹冠的單位幾何（第一次用到才建，之後共用）。 */
export function crownGeometry(kind: TreeShape): Geo {
  crowns ??= { conifer: coniferCrown(), broadleaf: broadleafCrown() };
  return crowns[kind];
}

const trunkGeometry = (): Geo => {
  const g = fromVertexData(CreateCylinderVertexData({ height: 1, diameterTop: 1.5, diameterBottom: 2, tessellation: 7, cap: Mesh.NO_CAP }));
  return mapPositions(g, (x, y, z) => [x, y + 0.5, z]);
};

/**
 * 'plain': faceted crowns in each tree's own colour (the coloured landmarks, the far ring).
 * 'leafy': a darker, slimmer crown as the shade inside, wrapped in photo leaf cards (oak / spruce).
 */
export type TreeLook = 'plain' | 'leafy';

const CORE: Record<TreeShape, number> = { conifer: 0.6, broadleaf: 0.9 }; // the shade inside, as a share of the crown's radius
const leafyCache = new Map<string, Geo>();

/** A leafy crown for trees about `aspect` (height ÷ canopy) tall: group 0 the core, group 1 the leaf cards. */
export function leafyCrown(kind: TreeShape, aspect: Aspect): Geo {
  const key = `${kind}:${aspect}`;
  let g = leafyCache.get(key);
  if (!g) {
    const core = mapPositions(cloneGeo(crownGeometry(kind)), (x, y, z) => [x * CORE[kind], y, z * CORE[kind]]);
    computeNormals(core); // 縮放後法向量要重算；仍是平面著色（頂點不共用）
    const cards = kind === 'conifer' ? coniferCards(aspect) : broadleafCards(BLOBS, aspect);
    g = merge([core, cards], true);
    leafyCache.set(key, g);
  }
  return g;
}

/** Leafy trees keep their hue but lighten (the leaf photo is already green), each a little different. Linear colour. */
function leafTint(t: Tree): Color3 {
  const c = toHsl(linear(t.color)); // 原作在線性色彩空間做 HSL
  return hsl(c.h, c.s * 0.6, 0.72 + 0.2 * hash01(t.x * 3, t.z * 3));
}

/** 一組實例：同一種樹冠（與長寬比）的所有樹。matrices 每 16 個數一棵，版面與 Three.js 的 elements 相同（平移在 12–14）。 */
export interface TreeSet {
  name: 'trunks' | TreeShape;
  aspect: Aspect | null;
  trees: Tree[];
  matrices: Float32Array;
  colors: Float32Array | null; // 線性 RGBA
}

const instanceMatrix = (t: Tree, sx: number, sy: number, out: Float32Array, i: number) => {
  const turn = Quaternion.RotationAxis(Vector3.Up(), hash01(t.z, t.x) * Math.PI * 2);
  Matrix.Compose(new Vector3(sx, sy, sx), turn, new Vector3(t.x, 0, t.z)).copyToArray(out, i * 16);
};

/** 樹的實例資料（不建網格；單元測試直接驗）。 */
export function treeLayout(trees: readonly Tree[], shape: (t: Tree) => TreeShape = mixedShape, look: TreeLook = 'plain'): TreeSet[] {
  const trunks = new Float32Array(trees.length * 16);
  trees.forEach((t, i) => {
    const r = Math.min(0.35, 0.2 + t.height * 0.004); // within the 0.35 m collision trunk
    instanceMatrix(t, r, t.height * TRUNK_TOP[shape(t)], trunks, i);
  });
  const sets: TreeSet[] = [{ name: 'trunks', aspect: null, trees: [...trees], matrices: trunks, colors: null }];
  const groups = (['conifer', 'broadleaf'] as const).flatMap((kind) => (look === 'plain'
    ? [{ kind, aspect: null as Aspect | null, mine: trees.filter((t) => shape(t) === kind) }]
    : ASPECTS.map((aspect) => ({ kind, aspect: aspect as Aspect | null, mine: trees.filter((t) => shape(t) === kind && aspectOf(t.height, t.canopy) === aspect) }))));
  for (const { kind, aspect, mine } of groups) {
    if (mine.length === 0) continue;
    const matrices = new Float32Array(mine.length * 16);
    const colors = new Float32Array(mine.length * 4);
    mine.forEach((t, i) => {
      instanceMatrix(t, t.canopy, t.height, matrices, i);
      const c = aspect === null ? linear(t.color) : leafTint(t);
      colors.set([c.r, c.g, c.b, 1], i * 4);
    });
    sets.push({ name: kind, aspect, trees: mine, matrices, colors });
  }
  return sets;
}

interface TreeMaterials { crown: Material; trunk: Material; core: Material; leaves: Record<TreeShape, PBRMaterial> }
let mats: TreeMaterials | null = null;
function materials(scene: Scene): TreeMaterials {
  if (mats && mats.crown.getScene() === scene) return mats;
  const leaves = (maps: { color: string; opacity: string }) => {
    const m = lit(scene, 'leaves', { roughness: 0.75 });
    m.alpha = 0; // 圖片載入前先藏起來（原作 visible: false）
    m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    m.backFaceCulling = true;
    loadMaps(scene, maps.color, [maps.opacity], (color, opacity) => {
      opacity!.getAlphaFromRGB = true;
      m.albedoTexture = color;
      m.opacityTexture = opacity!;
      m.alpha = 1;
      m.alphaCutOff = 0.5;
      m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
    });
    return m;
  };
  mats = {
    crown: lit(scene, 'crown', { roughness: 0.9 }),
    trunk: lit(scene, 'trunk', { color: '#6b4a2b', doubleSided: true, roughness: 0.95 }),
    core: lit(scene, 'leafy-core', { color: '#3d6428', roughness: 0.9 }), // dark: gaps between leaves read as shade
    leaves: { conifer: leaves(TEXTURES.spruce), broadleaf: leaves(TEXTURES.oak) },
  };
  return mats;
}

/** Trunks (one mesh) and crowns (one mesh per shape, and per aspect when leafy), coloured per tree; `shape` picks each tree's kind. */
export function buildTrees(scene: Scene, trees: readonly Tree[], shape: (t: Tree) => TreeShape = mixedShape, look: TreeLook = 'plain'): { root: TransformNode; meshes: Mesh[] } {
  const root = new TransformNode('trees', scene);
  const m = materials(scene);
  const meshes: Mesh[] = [];
  for (const set of treeLayout(trees, shape, look)) {
    let mesh: Mesh;
    if (set.name === 'trunks') {
      mesh = toMesh('trunks', trunkGeometry(), scene);
      mesh.material = m.trunk;
    } else if (set.aspect === null) {
      mesh = toMesh(set.name, crownGeometry(set.name), scene);
      mesh.material = m.crown;
    } else {
      mesh = toMesh(`${set.name}-${set.aspect}`, leafyCrown(set.name, set.aspect), scene, { keepWinding: true });
      const multi = new MultiMaterial(`leafy-${set.name}`, scene);
      multi.subMaterials.push(m.core, m.leaves[set.name]);
      mesh.material = multi;
    }
    mesh.thinInstanceSetBuffer('matrix', set.matrices, 16, true);
    if (set.colors) mesh.thinInstanceSetBuffer('color', set.colors, 4, true);
    mesh.parent = root;
    meshes.push(mesh);
  }
  return { root, meshes };
}
