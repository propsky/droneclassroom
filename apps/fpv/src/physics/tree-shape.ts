import { vec3, type Vec3 } from '../math/vec3';
import type { Obstacle, Tree } from './obstacles';

/**
 * 樹的形狀：畫面（render/tree-meshes）跟碰撞都從這裡拿同一份尺寸，撞到的就是看到的。
 * 樹冠在單位空間裡建（半徑 ≤ 1、高 0–1），每棵樹再乘上（canopy, height, canopy）。
 */
export type TreeShape = 'conifer' | 'broadleaf';

/**
 * 'plain'：一層層的多面錐（彩色地標樹、遠處那圈）。
 * 'leafy'：深色內芯外面包照片葉片（橡樹／雲杉）。
 */
export type TreeLook = 'plain' | 'leafy';

/** 兩個數字算出可重複的 0–1 雜訊。 */
export const hash01 = (a: number, b: number): number => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

/** 一半針葉、一半闊葉，由位置決定，所以同一棵樹永遠同一種。 */
export const mixedShape = (t: Tree): TreeShape => (hash01(t.x, t.z) < 0.5 ? 'conifer' : 'broadleaf');

/** 每棵樹繞垂直軸轉的角度（弧度）；畫面跟碰撞用同一個。 */
export const treeTurn = (t: Tree): number => hash01(t.z, t.x) * Math.PI * 2;

/** 樹幹頂端佔樹高的比例（闊葉的樹幹伸進樹冠裡）。 */
export const TRUNK_TOP: Record<TreeShape, number> = { conifer: 0.3, broadleaf: 0.5 };

/** 樹幹底部半徑（m）。 */
export const trunkRadius = (t: Tree): number => Math.min(0.35, 0.2 + t.height * 0.004);

/** 針葉樹冠的四層錐：底部高度、層高、半徑（單位空間），從 0.2 疊到 1。 */
export const CONIFER_TIERS: readonly (readonly [base: number, tall: number, radius: number])[] = [0, 1, 2, 3].map((k) => [0.2 + k * 0.18, 0.34 - k * 0.03, 1 - k * 0.2] as const);

/** 闊葉樹冠的幾團橢球：中心 x、y、z，半寬、半高（單位空間）。 */
export const BLOBS: readonly (readonly [x: number, y: number, z: number, w: number, h: number])[] = [
  [0, 0.62, 0, 0.78, 0.3],
  [0.42, 0.5, 0.15, 0.55, 0.2],
  [-0.3, 0.48, 0.35, 0.53, 0.2],
  [-0.15, 0.55, -0.4, 0.55, 0.22],
  [0.05, 0.85, 0.05, 0.55, 0.15],
  [0.1, 0.33, -0.05, 0.6, 0.1],
];

/**
 * 錐面是 9 邊形、頂點還會往內縮最多 12%，看得到的外緣大約是頂點半徑的這個比例；
 * 碰撞取這個寬度，擦過枝葉邊緣不會「明明沒碰到卻墜毀」。
 */
export const CROWN_LEAN = 0.9;

/** 一層層的錐疊起來的外輪廓：(半徑, 高度) 由下往上，單位空間。 */
function tieredOutline(): [number, number][] {
  const pts: [number, number][] = [];
  CONIFER_TIERS.forEach(([base, tall, radius], k) => {
    pts.push([radius, base]);
    const next = CONIFER_TIERS[k + 1];
    if (next && next[0] < base + tall) pts.push([radius * (1 - (next[0] - base) / tall), next[0]]); // 下一層從這裡蓋過去
    else pts.push([0, base + tall]);
  });
  return pts;
}

/** 照片葉片版針葉樹：一整個錐，枝條長度 = 1 − 0.92 ×（高度比例），見 tree-leaves 的 coniferCards。 */
const LEAFY_CONIFER_OUTLINE: [number, number][] = [[1, 0.2], [0.08, 1], [0, 1]];

/** 單位空間的針葉樹冠外輪廓（還沒乘 CROWN_LEAN）。 */
export const coniferOutline = (look: TreeLook): [number, number][] => (look === 'plain' ? tieredOutline() : LEAFY_CONIFER_OUTLINE);

/** 繞 Y 軸轉 `a`（跟 Babylon 的 Quaternion.RotationAxis(Up, a) 同方向）。 */
const turnY = (x: number, z: number, a: number): [number, number] => [x * Math.cos(a) + z * Math.sin(a), -x * Math.sin(a) + z * Math.cos(a)];

/** 一棵樹的碰撞體：樹幹圓柱，加上跟畫出來一樣形狀的樹冠（針葉 = 旋轉體輪廓，闊葉 = 幾顆橢球）。 */
export function treeColliders(t: Tree, shape: TreeShape, look: TreeLook): Obstacle[] {
  const top = t.height * TRUNK_TOP[shape];
  const trunk: Obstacle = { kind: 'cylinder', center: vec3(t.x, top / 2, t.z), axis: vec3(0, 1, 0), radius: trunkRadius(t), halfLength: top / 2, name: 'tree' };
  if (shape === 'conifer') {
    const profile = coniferOutline(look).map(([r, y]) => [r * t.canopy * CROWN_LEAN, y * t.height] as const);
    return [trunk, lathe(vec3(t.x, 0, t.z), profile)];
  }
  const a = treeTurn(t);
  return [trunk, ...BLOBS.map(([x, y, z, w, h]): Obstacle => {
    const [rx, rz] = turnY(x, z, a);
    return { kind: 'ellipsoid', center: vec3(t.x + rx * t.canopy, y * t.height, t.z + rz * t.canopy), radii: vec3(w * t.canopy, h * t.height, w * t.canopy), name: 'tree' };
  })];
}

/** 繞垂直軸的旋轉體；`profile` 是 (半徑, 高度) 由下往上，兩端會自動接回軸上。 */
function lathe(base: Vec3, profile: readonly (readonly [number, number])[]): Obstacle {
  const first = profile[0]!;
  const last = profile[profile.length - 1]!;
  const outline: [number, number][] = [[0, first[1]], ...profile.map(([r, y]) => [r, y] as [number, number])];
  if (last[0] !== 0) outline.push([0, last[1]]);
  return { kind: 'lathe', base, outline, maxRadius: Math.max(...outline.map(([r]) => r)), name: 'tree' };
}
