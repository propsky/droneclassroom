import * as THREE from 'three';
import { TRUCK, truckAt } from '../physics/truck';

/** Box truck (cab + cargo box) on the figure-8, placed from the same `truckAt` the simulator collides with. */
export class TruckView {
  readonly group = new THREE.Group();
  private readonly look = new THREE.Vector3();

  constructor() {
    const { length: l, width: w, height: h } = TRUCK;
    const part = (sx: number, sy: number, sz: number, color: string, z: number, y = sy / 2 + 0.5) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), new THREE.MeshLambertMaterial({ color }));
      m.position.set(0, y, z);
      return m;
    };
    const cargo = part(w, h - 0.6, l * 0.7, '#e8e8e4', -l * 0.15); // front of the truck is +Z
    const cab = part(w, h * 0.7, l * 0.25, '#d84315', l * 0.36);
    const glass = part(w * 0.9, 0.7, 0.05, '#28323c', l * 0.485, h * 0.7 * 0.75 + 0.5);
    const chassis = part(w * 0.9, 0.4, l, '#2b2b2b', 0, 0.45);
    this.group.add(cargo, cab, glass, chassis);
    for (const z of [-l * 0.38, -l * 0.15, l * 0.33]) for (const x of [-1, 1]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.35, 14), new THREE.MeshLambertMaterial({ color: '#151515' }));
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set((x * w) / 2, 0.5, z);
      this.group.add(wheel);
    }
  }

  /** Puts the truck where it is at sim time `tMs`, nose along the road (and its slope). */
  update(tMs: number): void {
    const t = truckAt(tMs);
    this.group.position.set(t.pos.x, t.pos.y, t.pos.z);
    this.group.lookAt(this.look.set(t.pos.x + t.dir.x, t.pos.y + t.dir.y, t.pos.z + t.dir.z));
  }
}
