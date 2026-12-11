import { Mesh, MeshBuilder, type Scene } from '@babylonjs/core';
import type { Vec3 } from '../math/vec3';
import { DRONE_MASK, flat } from './bjs';

/**
 * CREAFLY：外部視角裡無人機被樹（或其他障礙物）擋住時，在它的位置畫一個不被遮擋的圓環，
 * 一眼看出它在樹後面哪裡（遊戲常見的「透視標記」；FPV 畫面不畫）。
 */
export class XrayMarker {
  private readonly ring: Mesh;

  constructor(scene: Scene) {
    this.ring = MeshBuilder.CreateTorus('xray-ring', { diameter: 1, thickness: 0.06, tessellation: 32 }, scene);
    this.ring.rotation.x = Math.PI / 2; // 圓環轉到本地 XY 平面，配合 billboard 正對相機
    this.ring.bakeCurrentTransformIntoVertices();
    this.ring.billboardMode = Mesh.BILLBOARDMODE_ALL;
    this.ring.material = flat(scene, 'xray-ring', '#40c4ff', { depthTest: false, depthWrite: false, fog: false });
    this.ring.renderingGroupId = 1; // 畫在場景之後
    this.ring.layerMask = DRONE_MASK;
    this.ring.isPickable = false;
    this.ring.setEnabled(false);
  }

  update(at: Vec3 | null, droneScale: number): void {
    this.ring.setEnabled(at !== null);
    if (!at) return;
    this.ring.position.set(at.x, at.y, at.z);
    this.ring.scaling.setAll(0.45 * droneScale);
  }
}
