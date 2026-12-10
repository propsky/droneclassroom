import { Color3, Matrix, Quaternion, Vector3, type Material, type Mesh, type Scene } from '@babylonjs/core';
import { seeded } from '../physics/obstacles';
import { hsl, lit, toMesh, type Geo } from './bjs';
import { FLAT_GROUND, type WeedGround } from './weed-ground';

/**
 * Weed clumps on the open field (scenery only, no collision), drawn only within `radius` of the craft:
 * one `tile`-sized pattern repeats over the field, so a weed keeps its place on the ground as the craft moves.
 * 4 200 clumps per 100 m tile: three times the first density (8 000 over 240 m square).
 * `ground` keeps them off the road and stands them on the hill.
 */
export const WEEDS = {
  count: 4200,
  tile: 100, // m, side of the repeating pattern
  radius: 50, // m around the craft
  clear: 2.5, // m kept clear around the launch pad
  height: 0.3, // m, a clump at size 1
  sizeRange: [0.6, 1.5] as const,
  minMove: 0.5, // m the craft moves before the weeds are rearranged
} as const;

/** Where a pattern point lands in the tile copy around `centre` (within ±tile/2 on each axis). */
export function nearestCopy(base: number, centre: number, tile: number = WEEDS.tile): number {
  const d = (((base - centre) % tile) + tile * 1.5) % tile - tile / 2;
  return centre + d;
}

/** How a clump looks: its mesh and material (built when a scene exists) and per-clump colour (uses exactly 3 draws of `rand`). */
export interface WeedLook {
  build(scene: Scene): { geometry: Geo; material: Material; keepWinding?: boolean };
  /** 線性顏色，乘上材質顏色。 */
  tint(rand: () => number): Color3;
}

/** Three thin blades crossed at 60°; normals point up so the clump shades like the ground around it. */
function clumpGeometry(): Geo {
  const g: Geo = { positions: [], normals: [], indices: [] };
  const w = WEEDS.height * 0.35;
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI) / 3;
    const [cx, cz] = [Math.cos(a) * (w / 2), Math.sin(a) * (w / 2)];
    const lean = (k - 1) * 0.04;
    for (const p of [[-cx, 0, -cz], [cx, 0, cz], [lean, WEEDS.height, -lean]]) {
      g.indices.push(g.positions.length / 3);
      g.positions.push(...p);
      g.normals!.push(0, 1, 0);
    }
  }
  return g;
}

/** Untextured look: three blades of random green (hue 75–140°). */
export const plainWeeds = (): WeedLook => ({
  build: (scene) => ({ geometry: clumpGeometry(), material: lit(scene, 'weeds', { doubleSided: true }), keepWinding: true }),
  tint: (rand) => hsl((75 + rand() * 65) / 360, 0.35 + rand() * 0.3, 0.3 + rand() * 0.2).toLinearSpace(),
});

interface Clump { x: number; z: number; size: number; turn: Quaternion }

/** Weeds of random colour (from `look`) and size 0.6–1.5×, seeded so every load looks the same. */
export class WeedField {
  readonly count = WEEDS.count;
  /** 每 16 個數一叢的實例矩陣（藏起來的縮放為 0），版面同 Three.js 的 elements（平移在 12–14）。 */
  readonly matrices = new Float32Array(WEEDS.count * 16);
  readonly colors = new Float32Array(WEEDS.count * 4);
  mesh: Mesh | null = null;
  private readonly clumps: Clump[] = [];
  private last: { x: number; z: number } | null = null;
  private readonly m = new Matrix();
  private readonly at = new Vector3();
  private readonly size = new Vector3();

  constructor(private readonly pad: { x: number; z: number }, private readonly ground: WeedGround = FLAT_GROUND, private readonly look: WeedLook = plainWeeds()) {
    const rand = seeded(20261204);
    const [lo, hi] = WEEDS.sizeRange;
    for (let i = 0; i < WEEDS.count; i++) {
      this.clumps.push({ x: rand() * WEEDS.tile, z: rand() * WEEDS.tile, size: lo + rand() * (hi - lo), turn: Quaternion.RotationAxis(Vector3.Up(), rand() * Math.PI * 2) });
      const c = look.tint(rand);
      this.colors.set([c.r, c.g, c.b, 1], i * 4);
    }
    this.follow({ x: 0, z: 0 });
  }

  /** 建成網格（thousands of tiny clumps: receive shadows only）。 */
  attach(scene: Scene): Mesh {
    const { geometry, material, keepWinding } = this.look.build(scene);
    const mesh = toMesh('weeds', geometry, scene, { keepWinding: keepWinding ?? false });
    mesh.material = material;
    mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    mesh.thinInstanceSetBuffer('color', this.colors, 4, true);
    mesh.thinInstanceRefreshBoundingInfo(false);
    mesh.receiveShadows = true;
    this.mesh = mesh;
    return mesh;
  }

  /** Lays the weeds out around the craft (horizontal position); small moves are skipped. */
  follow(p: { x: number; z: number }): void {
    if (this.last && Math.hypot(p.x - this.last.x, p.z - this.last.z) < WEEDS.minMove) return;
    this.last = { x: p.x, z: p.z };
    this.clumps.forEach((c, i) => {
      const x = nearestCopy(c.x, p.x);
      const z = nearestCopy(c.z, p.z);
      const shown = Math.hypot(x - p.x, z - p.z) <= WEEDS.radius && Math.hypot(x - this.pad.x, z - this.pad.z) >= WEEDS.clear && this.ground.allows(x, z);
      const s = shown ? c.size : 0;
      Matrix.ComposeToRef(this.size.set(s, s, s), c.turn, this.at.set(x, shown ? this.ground.heightAt(x, z) : 0, z), this.m);
      this.m.copyToArray(this.matrices, i * 16);
    });
    if (this.mesh) {
      this.mesh.thinInstanceBufferUpdated('matrix');
      this.mesh.thinInstanceRefreshBoundingInfo(false); // culling follows the moved clumps
    }
  }
}
