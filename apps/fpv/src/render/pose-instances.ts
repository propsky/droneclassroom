import { Matrix, TransformNode, type Material, type Mesh, type Scene } from '@babylonjs/core';
import { DRONE_MASK } from './bjs';

/**
 * One shape drawn many times with different poses: every mesh of `shape` becomes a thin-instanced
 * copy (its transform relative to `root` baked into the vertices), so N poses cost one draw call per part.
 * The source meshes are disposed.
 */
export class PoseInstances {
  readonly root: TransformNode;
  private readonly parts: Mesh[] = [];
  private readonly buffer: Float32Array;

  constructor(scene: Scene, name: string, shape: { root: TransformNode; meshes: readonly Mesh[] }, max: number, material: (m: Mesh) => Material) {
    this.root = new TransformNode(name, scene);
    this.buffer = new Float32Array(max * 16);
    shape.root.position.setAll(0);
    shape.root.rotationQuaternion = null;
    shape.root.rotation.setAll(0);
    shape.root.scaling.setAll(1);
    shape.root.computeWorldMatrix(true);
    for (const m of shape.meshes) {
      const world = m.computeWorldMatrix(true).clone();
      const part = m.clone(`${name}-${m.name}`, null, true, false)!;
      part.parent = null;
      part.position.setAll(0);
      part.rotationQuaternion = null;
      part.rotation.setAll(0);
      part.scaling.setAll(1);
      part.makeGeometryUnique();
      part.bakeTransformIntoVertices(world);
      part.material = material(m);
      part.layerMask = DRONE_MASK;
      part.isPickable = false;
      part.alwaysSelectAsActiveMesh = true; // 原作 frustumCulled = false
      part.thinInstanceSetBuffer('matrix', this.buffer, 16, false);
      part.thinInstanceCount = 0;
      part.parent = this.root;
      part.setEnabled(true);
      this.parts.push(part);
    }
    shape.root.dispose(false, false);
  }

  set(i: number, pose: Matrix): void {
    pose.copyToArray(this.buffer, i * 16);
  }

  /** Draw the first `n` poses set since the last call. */
  show(n: number): void {
    for (const p of this.parts) {
      p.thinInstanceBufferUpdated('matrix');
      p.thinInstanceCount = n;
    }
  }

  setVisible(on: boolean): void {
    this.root.setEnabled(on);
  }
}
