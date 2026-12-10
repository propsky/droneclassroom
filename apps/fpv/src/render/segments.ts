import { VertexBuffer, type Mesh, type Scene } from '@babylonjs/core';
import { DRONE_MASK, dynamicMesh, lineMaterial, setDrawRange, uploadRange } from './bjs';

/**
 * 固定容量的線段集合（原作的 THREE.LineSegments）：每段兩個頂點，頂點色（sRGB，不打光）。
 * 每次 `commit(n)` 只上傳前 n 段。
 */
export class Segments {
  readonly mesh: Mesh;
  readonly positions: Float32Array;
  readonly colors: Float32Array;

  constructor(scene: Scene, name: string, private readonly max: number, color = '#ffffff') {
    this.positions = new Float32Array(max * 2 * 3);
    this.colors = new Float32Array(max * 2 * 4).fill(1);
    const index = new Uint32Array(max * 2).map((_, i) => i);
    this.mesh = dynamicMesh(name, scene, max * 2, index, { colors: true });
    this.mesh.material = lineMaterial(scene, name, color);
    this.mesh.layerMask = DRONE_MASK;
    this.mesh.isPickable = false;
    setDrawRange(this.mesh, 0);
  }

  /** 第 i 段的兩端。 */
  set(i: number, a: readonly [number, number, number], b: readonly [number, number, number]): void {
    this.positions.set(a, i * 6);
    this.positions.set(b, i * 6 + 3);
  }

  setColor(i: number, r: number, g: number, b: number): void {
    this.colors.set([r, g, b, 1, r, g, b, 1], i * 8);
  }

  commit(n: number, colors = false): void {
    n = Math.min(n, this.max);
    uploadRange(this.mesh, VertexBuffer.PositionKind, this.positions, 0, n * 6);
    if (colors) uploadRange(this.mesh, VertexBuffer.ColorKind, this.colors, 0, n * 8);
    setDrawRange(this.mesh, n * 2);
  }

  setVisible(on: boolean): void {
    this.mesh.setEnabled(on);
  }
}
