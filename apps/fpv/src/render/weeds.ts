import * as THREE from 'three';
import { seeded } from '../physics/obstacles';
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

/** How a clump looks: its mesh, material and per-clump colour (multiplies the material; uses exactly 3 draws of `rand`). */
export interface WeedLook {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  tint(rand: () => number, out: THREE.Color): THREE.Color;
}

/** Three thin blades crossed at 60°; normals point up so the clump shades like the ground around it. */
function clumpGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const w = WEEDS.height * 0.35;
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI) / 3;
    const [cx, cz] = [Math.cos(a) * (w / 2), Math.sin(a) * (w / 2)];
    const lean = (k - 1) * 0.04;
    pos.push(-cx, 0, -cz, cx, 0, cz, lean, WEEDS.height, -lean);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: pos.length / 3 }, () => [0, 1, 0]).flat(), 3));
  return g;
}

/** Untextured look: three blades of random green (hue 75–140°). */
export const plainWeeds = (): WeedLook => ({
  geometry: clumpGeometry(),
  material: new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }),
  tint: (rand, out) => out.setHSL((75 + rand() * 65) / 360, 0.35 + rand() * 0.3, 0.3 + rand() * 0.2, THREE.SRGBColorSpace),
});

interface Clump { x: number; z: number; size: number; turn: THREE.Quaternion }

/** Weeds of random colour (from `look`) and size 0.6–1.5×, seeded so every load looks the same. */
export class WeedField {
  readonly mesh: THREE.InstancedMesh;
  private readonly clumps: Clump[] = [];
  private last: { x: number; z: number } | null = null;
  private readonly m = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();

  constructor(private readonly pad: { x: number; z: number }, private readonly ground: WeedGround = FLAT_GROUND, look: WeedLook = plainWeeds()) {
    this.mesh = new THREE.InstancedMesh(look.geometry, look.material, WEEDS.count);
    const rand = seeded(20261204);
    const up = new THREE.Vector3(0, 1, 0);
    const color = new THREE.Color();
    const [lo, hi] = WEEDS.sizeRange;
    for (let i = 0; i < WEEDS.count; i++) {
      this.clumps.push({ x: rand() * WEEDS.tile, z: rand() * WEEDS.tile, size: lo + rand() * (hi - lo), turn: new THREE.Quaternion().setFromAxisAngle(up, rand() * Math.PI * 2) });
      this.mesh.setColorAt(i, look.tint(rand, color));
    }
    this.mesh.userData.shadow = 'receive'; // thousands of tiny clumps: not worth a shadow each
    this.follow({ x: 0, z: 0 });
  }

  /** Lays the weeds out around the craft (horizontal position); small moves are skipped. */
  follow(p: { x: number; z: number }): void {
    if (this.last && Math.hypot(p.x - this.last.x, p.z - this.last.z) < WEEDS.minMove) return;
    this.last = { x: p.x, z: p.z };
    this.clumps.forEach((c, i) => {
      const x = nearestCopy(c.x, p.x);
      const z = nearestCopy(c.z, p.z);
      const shown = Math.hypot(x - p.x, z - p.z) <= WEEDS.radius && Math.hypot(x - this.pad.x, z - this.pad.z) >= WEEDS.clear && this.ground.allows(x, z);
      this.mesh.setMatrixAt(i, this.m.compose(this.at.set(x, shown ? this.ground.heightAt(x, z) : 0, z), c.turn, this.scale.setScalar(shown ? c.size : 0)));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.computeBoundingSphere(); // culling follows the moved clumps
  }
}
