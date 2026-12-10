import { vec3, type Vec3 } from '../math/vec3';
import { FIGURE8, onHill, roadDistance } from './figure8';
import { mixedShape, treeColliders, type TreeLook, type TreeShape } from './tree-shape';

/**
 * Solid things in a venue. The simulator collides with them and the renderer draws them from the
 * same data, so what you see is what you hit. Positions are fixed (seeded), so flights replay alike.
 */
export type ObstacleName = 'tree' | 'balloon' | 'drum' | 'truck' | 'gate'; // CREAFLY：gate＝穿門賽道的門框 // shown in the crash reason
/** `vel`: a moving obstacle's velocity (m/s), so a hit counts the closing speed. */
export type Obstacle =
  | { kind: 'cylinder'; center: Vec3; axis: Vec3; radius: number; halfLength: number; name: ObstacleName; vel?: Vec3 }
  | { kind: 'sphere'; center: Vec3; radius: number; name: ObstacleName; vel?: Vec3 }
  /** 軸對齊的橢球（x、z 半徑相同，所以樹轉向不影響它的形狀）。 */
  | { kind: 'ellipsoid'; center: Vec3; radii: Vec3; name: ObstacleName; vel?: Vec3 }
  /** 繞垂直軸的旋轉體：`outline` 是 (半徑, 離 `base` 的高度) 的封閉多邊形，頭尾在軸上（針葉樹冠）。 */
  | { kind: 'lathe'; base: Vec3; outline: readonly (readonly [number, number])[]; maxRadius: number; name: ObstacleName; vel?: Vec3 };

export interface Tree { x: number; z: number; height: number; canopy: number; color: string }
export interface Balloon { center: Vec3; radius: number; colors: readonly string[] }
export interface Drum { center: Vec3; axis: Vec3; radius: number; height: number }

const UP = vec3(0, 1, 0);

/** Field centre landmark: a cross (十) of coloured trees 30 m apart; −Z is the way the pilot faces. */
export const CROSS_TREES: readonly Tree[] = [
  { x: 0, z: 0, height: 12, canopy: 3.5, color: '#8a8f96' }, // grey, centre
  { x: 0, z: -30, height: 12, canopy: 3.5, color: '#2f7de1' }, // blue, front
  { x: 30, z: 0, height: 12, canopy: 3.5, color: '#ff7eb6' }, // pink, right
  { x: 0, z: 30, height: 12, canopy: 3.5, color: '#e53935' }, // red, back
  { x: -30, z: 0, height: 12, canopy: 3.5, color: '#fdd835' }, // yellow, left
];

export const GRASS_START = vec3(15, 0, 45); // behind the cross, facing the 30 m gap between the grey and pink trees
const CLEAR_RADIUS = 50; // no random trees inside the central 100 m circle
/** m, the open field is ±FIELD_HALF in X and Z (400 × 400 m). The first trees were scattered over ±100 m. */
export const FIELD_HALF = 200;
const FIRST_HALF = 100;

/** Seeded generator in [0, 1). */
export function seeded(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/** Tree heights vary 0.8–5× their base height (the canopy keeps its width). */
export const TREE_HEIGHT_RANGE = [0.8, 5] as const;

/** A random green: hue 85–145°, never yellow or teal, mid-dark so the trees stay trees. */
export function randomGreen(rand: () => number): string {
  const hue = 85 + rand() * 60;
  return `hsl(${hue.toFixed(0)}, ${(35 + rand() * 30).toFixed(0)}%, ${(20 + rand() * 18).toFixed(0)}%)`;
}

const heightFactor = (rand: () => number) => TREE_HEIGHT_RANGE[0] + rand() * (TREE_HEIGHT_RANGE[1] - TREE_HEIGHT_RANGE[0]);

/**
 * Seeded scatter of green trees in the field, outside the central circle and clear of the pad.
 * Positions come from `seed`; height and colour from a second sequence, so the layout stays put.
 */
function scatteredTrees(count: number, seed: number, half: number, inner = 0, avoid: readonly Tree[] = []): Tree[] {
  const rand = seeded(seed);
  const look = seeded(seed + 7919);
  const out: Tree[] = [];
  for (let tries = 0; out.length < count && tries < count * 40; tries++) {
    const x = (rand() * 2 - 1) * (half - 4);
    const z = (rand() * 2 - 1) * (half - 4);
    const base = 6 + rand() * 7;
    rand(); // was the two-colour pick; kept so the positions do not move
    const tree = { x, z, height: base * heightFactor(look), canopy: base * 0.28, color: randomGreen(look) };
    if (Math.hypot(x, z) < CLEAR_RADIUS) continue;
    if (Math.hypot(x - GRASS_START.x, z - GRASS_START.z) < 20) continue; // keep the pad and LOS spot open
    if (Math.max(Math.abs(x), Math.abs(z)) < inner) continue; // the ring outside the first scatter
    if ([...avoid, ...out].some((t) => Math.hypot(t.x - x, t.z - z) < 8)) continue;
    out.push(tree);
  }
  return out;
}
/** Trees keep clear of the figure-8 road and its hill. */
const offRoad = (t: Tree) => roadDistance(t.x, t.z) > FIGURE8.roadHalfWidth + t.canopy + 2 && !onHill(t.x, t.z, t.canopy + 2);
const FIRST_TREES = scatteredTrees(45, 20261201, FIRST_HALF);
/** 45 trees over the first ±100 m, 135 more in the ring out to ±200 m (same density); none on the road or hill. */
export const FIELD_TREES: readonly Tree[] = [...FIRST_TREES, ...scatteredTrees(135, 20261205, FIELD_HALF, FIRST_HALF, FIRST_TREES)].filter(offRoad);

const BALLOON_COLORS: readonly (readonly string[])[] = [
  ['#e53935', '#fdd835'], ['#2f7de1', '#ffffff'], ['#8e3fc0', '#ff9800'], ['#00a86b', '#ffffff', '#e53935'],
  ['#ff7a1a', '#1e4fb4'], ['#f06292', '#ffffff'], ['#fdd835', '#00897b'], ['#3949ab', '#ffca28', '#ffffff'],
];
/** More balloons over the whole field, seeded, apart from each other; bottom still above 50 m. */
function moreBalloons(count: number, seed: number, avoid: readonly Balloon[]): Balloon[] {
  const rand = seeded(seed);
  const out: Balloon[] = [];
  for (let tries = 0; out.length < count && tries < count * 50; tries++) {
    const radius = 10 + rand() * 4;
    const center = vec3((rand() * 2 - 1) * (FIELD_HALF - 15), 70 + rand() * 90, (rand() * 2 - 1) * (FIELD_HALF - 15));
    const colors = BALLOON_COLORS[Math.floor(rand() * BALLOON_COLORS.length)]!;
    const apart = (b: Balloon) => Math.hypot(b.center.x - center.x, b.center.y - center.y, b.center.z - center.z) > b.radius + radius + 25;
    if ([...avoid, ...out].every(apart)) out.push({ center, radius, colors });
  }
  return out;
}

/** Hot-air balloons: envelope radius ≥ 10 m, total height > 20 m, bottom more than 50 m up. 4 first ones + 8. */
const FIRST_BALLOONS: readonly Balloon[] = [
  { center: vec3(-60, 72, -45), radius: 12, colors: ['#e53935', '#fdd835'] },
  { center: vec3(55, 88, -70), radius: 11, colors: ['#2f7de1', '#ffffff'] },
  { center: vec3(70, 70, 35), radius: 10, colors: ['#8e3fc0', '#ff9800'] },
  { center: vec3(-45, 100, 65), radius: 14, colors: ['#00a86b', '#ffffff', '#e53935'] },
];
export const BALLOONS: readonly Balloon[] = [...FIRST_BALLOONS, ...moreBalloons(8, 20261205, FIRST_BALLOONS)];
export const BASKET = { size: 2.2, drop: 4 } as const; // m below the envelope

/** Dome stadium drums: radius 5 m, 3 m tall, 20 m in from the stands; one standing, one lying. */
export const DRUMS: readonly Drum[] = [
  { center: vec3(41, 1.5, -41), axis: UP, radius: 5, height: 3 },
  { center: vec3(-41, 5, -41), axis: vec3(Math.SQRT1_2, 0, Math.SQRT1_2), radius: 5, height: 3 },
];

/** 草地上會撞到的樹，跟畫面怎麼畫它們：中央十字是一層層的彩色針葉樹，其餘是照片葉片、針葉闊葉各半。 */
export const TREE_GROUPS: readonly { trees: readonly Tree[]; shape: (t: Tree) => TreeShape; look: TreeLook }[] = [
  { trees: CROSS_TREES, shape: () => 'conifer', look: 'plain' },
  { trees: FIELD_TREES, shape: mixedShape, look: 'leafy' },
];

export const GRASS_OBSTACLES: readonly Obstacle[] = [
  ...TREE_GROUPS.flatMap(({ trees, shape, look }) => trees.flatMap((t) => treeColliders(t, shape(t), look))),
  ...BALLOONS.map((b): Obstacle => ({ kind: 'sphere', center: b.center, radius: b.radius, name: 'balloon' })),
];

export const DOME_OBSTACLES: readonly Obstacle[] = DRUMS.map((d) => ({
  kind: 'cylinder', center: d.center, axis: d.axis, radius: d.radius, halfLength: d.height / 2, name: 'drum',
}));
