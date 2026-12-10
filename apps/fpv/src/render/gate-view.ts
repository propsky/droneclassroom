import { MeshBuilder, TransformNode, type Mesh, type Scene, type StandardMaterial } from '@babylonjs/core';
import { FIELD_COURSE, GATE_HEIGHT, GATE_TUBE, GATE_WIDTH, type Gate } from '../race/course';
import { flat } from './bjs';

/**
 * CREAFLY：穿門賽道的門（兩個畫面都看得到）。框的位置、粗細和 race/course.ts 的碰撞一樣。
 * 下一道要穿的門亮綠、再下一道黃、其他白；下一道門的開口蒙一層淡綠，FPV 裡遠遠就看得到。
 */
export class GateView {
  readonly root: TransformNode;
  private readonly frames: Mesh[][] = [];
  private readonly glow: Mesh[] = [];
  private readonly mat: Record<'next' | 'after' | 'rest', StandardMaterial>;
  private shown: number | null | undefined = undefined;

  constructor(scene: Scene, course: readonly Gate[] = FIELD_COURSE) {
    this.root = new TransformNode('race-gates', scene);
    this.mat = { next: flat(scene, 'gate-next', '#00e676'), after: flat(scene, 'gate-after', '#ffd600'), rest: flat(scene, 'gate-rest', '#eceff1') };
    const veil = flat(scene, 'gate-veil', '#00e676', { alpha: 0.18, doubleSided: true, depthWrite: false });
    course.forEach((g, k) => {
      const node = new TransformNode(`gate${k}`, scene);
      node.parent = this.root;
      node.position.set(g.x, 0, g.z);
      node.rotation.y = (g.headingDeg * Math.PI) / 180; // 本地 −Z＝前進方向、+X＝門的右方（同 race/course.ts 的 gateAxes）
      const half = GATE_WIDTH / 2 + GATE_TUBE;
      const top = g.bottom + GATE_HEIGHT + GATE_TUBE;
      const tube = (name: string, length: number) => {
        const m = MeshBuilder.CreateCylinder(name, { diameter: 2 * GATE_TUBE, height: length, tessellation: 10 }, scene);
        m.parent = node;
        m.isPickable = false;
        return m;
      };
      const parts: Mesh[] = [];
      for (const side of [-1, 1]) {
        const post = tube(`gate${k}-post`, top);
        post.position.set(side * half, top / 2, 0);
        parts.push(post);
      }
      for (const y of [top, g.bottom - GATE_TUBE]) {
        const bar = tube(`gate${k}-bar`, 2 * (half + GATE_TUBE));
        bar.rotation.z = Math.PI / 2;
        bar.position.set(0, y, 0);
        parts.push(bar);
      }
      const plane = MeshBuilder.CreatePlane(`gate${k}-veil`, { width: GATE_WIDTH, height: GATE_HEIGHT }, scene);
      plane.parent = node;
      plane.position.set(0, g.bottom + GATE_HEIGHT / 2, 0);
      plane.material = veil;
      plane.isPickable = false;
      this.frames.push(parts);
      this.glow.push(plane);
    });
    this.root.setEnabled(false);
  }

  /** `next`：下一道要穿的門；null＝沒開賽道（整個藏起來）。 */
  update(next: number | null): void {
    if (next === this.shown) return;
    this.shown = next;
    this.root.setEnabled(next !== null);
    if (next === null) return;
    const n = this.frames.length;
    this.frames.forEach((parts, k) => {
      const m = k === next ? this.mat.next : k === (next + 1) % n ? this.mat.after : this.mat.rest;
      for (const p of parts) p.material = m;
      this.glow[k]!.setEnabled(k === next);
    });
  }
}
