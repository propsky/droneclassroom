import { Mesh, MeshBuilder, TransformNode, type Scene } from '@babylonjs/core';
import { DEG, type Vec3 } from '../math/vec3';
import type { Mark } from '../drills/types';
import { DRONE_MASK, flat, groundQuad, toMesh, type Geo } from './bjs';
import { groundDisc } from './arena-dome';

const COLOR = { target: '#ffd600', line: '#ffffff', band: '#4fc3f7', gate: '#ff9100', ring: '#4fc3f7' } as const;
const LIFT = 0.03; // above the ground, so it does not flicker against it

/** 水平的環（內外半徑），法向量朝上。 */
function annulus(r0: number, r1: number, segments: number): Geo {
  const g: Geo = { positions: [], normals: [], indices: [] };
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    g.positions.push(r0 * c, 0, r0 * s, r1 * c, 0, r1 * s);
    g.normals!.push(0, 1, 0, 0, 1, 0);
    if (i > 0) {
      const k = 2 * i;
      g.indices.push(k - 2, k, k - 1, k - 1, k, k + 1);
    }
  }
  return g;
}

/** One course mark as meshes, in pad-local metres (the parent node is placed at the course origin). */
function build(scene: Scene, m: Mark, parent: TransformNode): void {
  const see = (n: string, color: string, opacity: number) => flat(scene, n, color, { alpha: opacity, doubleSided: true, depthWrite: false });
  const own = (mesh: Mesh) => {
    mesh.parent = parent;
    mesh.isPickable = false;
    return mesh;
  };
  switch (m.kind) {
    case 'disc': {
      const fill = own(toMesh('target', groundDisc(m.radius, 48), scene));
      fill.material = see('target-fill', COLOR.target, 0.25);
      const edge = own(toMesh('target-edge', annulus(m.radius - 0.08, m.radius, 48), scene));
      edge.material = see('target-edge', COLOR.target, 0.9);
      for (const o of [fill, edge]) o.position.set(m.at.x, m.at.y + LIFT, m.at.z);
      return;
    }
    case 'line': {
      const dx = m.to.x - m.from.x;
      const dz = m.to.z - m.from.z;
      const strip = own(toMesh('line', groundQuad(0.15, Math.hypot(dx, dz)), scene));
      strip.material = see('line', COLOR.line, 0.85);
      strip.rotation.y = Math.atan2(-dx, -dz); // 長邊（−Z）轉向線的方向
      strip.position.set((m.from.x + m.to.x) / 2, LIFT, (m.from.z + m.to.z) / 2);
      return;
    }
    case 'band': {
      const band = own(MeshBuilder.CreateCylinder('band', { diameter: 2 * m.radius, height: m.high - m.low, tessellation: 48, cap: Mesh.NO_CAP, sideOrientation: Mesh.DOUBLESIDE }, scene));
      band.material = see('band', COLOR.band, 0.18);
      band.position.set(m.at.x, (m.low + m.high) / 2, m.at.z);
      band.layerMask = DRONE_MASK; // external view only: the goggle would sit inside it
      return;
    }
    case 'gate': {
      const g = new TransformNode('gate', scene);
      g.parent = parent;
      const mat = see('gate', COLOR.gate, 0.9);
      const bar = (w: number, h: number, x: number, y: number) => {
        const b = MeshBuilder.CreateBox('gate-bar', { width: w, height: h, depth: 0.1 }, scene);
        b.material = mat;
        b.position.set(x, y, 0);
        b.parent = g;
        b.isPickable = false;
      };
      const half = m.width / 2;
      bar(0.12, m.high, -half, m.high / 2); // posts from the ground
      bar(0.12, m.high, half, m.high / 2);
      bar(m.width, 0.12, 0, m.high); // top
      bar(m.width, 0.06, 0, m.low); // bottom of the opening
      g.position.set(m.at.x, 0, m.at.z);
      g.rotation.y = -m.dirDeg * DEG; // face along the direction of travel
      return;
    }
    case 'ring': {
      // Drawn on the ground: in the air the goggle would fly inside it. The height is in the band/checks.
      const ring = own(toMesh('ring', annulus(m.radius - 0.1, m.radius + 0.1, 128), scene));
      ring.material = see('ring', COLOR.ring, 0.8);
      ring.position.set(m.center.x, LIFT, m.center.z);
      return;
    }
  }
}

/** The drill's course in the scene; rebuilt only when the course changes. Seen by both cameras. */
export class CourseView {
  readonly root: TransformNode;
  private shown: readonly Mark[] | null = null;

  constructor(private readonly scene: Scene) {
    this.root = new TransformNode('course', scene);
  }

  update(course: { marks: readonly Mark[]; origin: Vec3 } | null): void {
    if ((course?.marks ?? null) === this.shown) return;
    this.shown = course?.marks ?? null;
    for (const child of this.root.getChildren()) child.dispose(false, true);
    if (!course) return;
    this.root.position.set(course.origin.x, course.origin.y, course.origin.z);
    for (const m of course.marks) build(this.scene, m, this.root);
  }
}
