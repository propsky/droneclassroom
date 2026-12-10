import { Mesh, MeshBuilder, Quaternion, TransformNode, type Scene } from '@babylonjs/core';
import { TRUCK, truckAt } from '../physics/truck';
import { lit } from './bjs';

/** Box truck (cab + cargo box) on the figure-8, placed from the same `truckAt` the simulator collides with. */
export class TruckView {
  readonly root: TransformNode;
  readonly meshes: Mesh[] = [];

  constructor(scene: Scene) {
    this.root = new TransformNode('truck', scene);
    const { length: l, width: w, height: h } = TRUCK;
    const part = (n: string, sx: number, sy: number, sz: number, color: string, z: number, y = sy / 2 + 0.5, rough = 0.6) => {
      const m = MeshBuilder.CreateBox(n, { width: sx, height: sy, depth: sz }, scene);
      m.material = lit(scene, n, { color, roughness: rough });
      m.position.set(0, y, z);
      m.parent = this.root;
      this.meshes.push(m);
      return m;
    };
    part('truck-cargo', w, h - 0.6, l * 0.7, '#e8e8e4', -l * 0.15); // front of the truck is +Z
    part('truck-cab', w, h * 0.7, l * 0.25, '#d84315', l * 0.36, undefined, 0.4);
    part('truck-glass', w * 0.9, 0.7, 0.05, '#28323c', l * 0.485, h * 0.7 * 0.75 + 0.5, 0.1);
    part('truck-chassis', w * 0.9, 0.4, l, '#2b2b2b', 0, 0.45);
    const tyre = lit(scene, 'truck-wheel', { color: '#151515', roughness: 0.9 });
    for (const z of [-l * 0.38, -l * 0.15, l * 0.33]) for (const x of [-1, 1]) {
      const wheel = MeshBuilder.CreateCylinder('wheel', { diameter: 1, height: 0.35, tessellation: 14 }, scene);
      wheel.material = tyre;
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set((x * w) / 2, 0.5, z);
      wheel.parent = this.root;
      this.meshes.push(wheel);
    }
  }

  /** Puts the truck where it is at sim time `tMs`, nose along the road (and its slope). */
  update(tMs: number): void {
    const t = truckAt(tMs);
    this.root.position.set(t.pos.x, t.pos.y, t.pos.z);
    // 車頭（+Z）轉向行進方向：先俯仰（繞 X）再偏航（繞 Y），等同原作 Object3D.lookAt
    const { x, y, z } = t.dir;
    this.root.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.atan2(x, z), -Math.atan2(y, Math.hypot(x, z)), 0);
  }
}
