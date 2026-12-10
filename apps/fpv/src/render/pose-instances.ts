import * as THREE from 'three';
import { DRONE_LAYER } from './drone-mesh';

/**
 * One shape drawn many times with different poses: every mesh of `shape` becomes an
 * InstancedMesh (its local transform baked into the geometry), so N poses cost one draw call per part.
 */
export class PoseInstances {
  readonly group = new THREE.Group();
  private readonly parts: THREE.InstancedMesh[] = [];

  constructor(shape: THREE.Object3D, max: number, material: (m: THREE.Mesh) => THREE.Material) {
    shape.updateMatrixWorld(true);
    shape.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const part = new THREE.InstancedMesh((o.geometry as THREE.BufferGeometry).clone().applyMatrix4(o.matrixWorld), material(o), max);
      part.frustumCulled = false;
      part.layers.set(DRONE_LAYER);
      this.parts.push(part);
      this.group.add(part);
    });
  }

  set(i: number, pose: THREE.Matrix4): void {
    for (const p of this.parts) p.setMatrixAt(i, pose);
  }

  /** Draw the first `n` poses set since the last call. */
  show(n: number): void {
    for (const p of this.parts) {
      p.count = n;
      p.instanceMatrix.needsUpdate = true;
    }
  }
}
