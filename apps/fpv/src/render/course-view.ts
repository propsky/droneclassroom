import * as THREE from 'three';
import { DEG, type Vec3 } from '../math/vec3';
import type { Mark } from '../drills/types';
import { DRONE_LAYER } from './drone-mesh';

const COLOR = { target: '#ffd600', line: '#ffffff', band: '#4fc3f7', gate: '#ff9100', ring: '#4fc3f7' } as const;
const see = (color: string, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });
const LIFT = 0.03; // above the ground, so it does not flicker against it

/** One course mark as a mesh group, in pad-local metres (the group is placed at the origin). */
function build(m: Mark): THREE.Object3D {
  switch (m.kind) {
    case 'disc': {
      const g = new THREE.Group();
      const fill = new THREE.Mesh(new THREE.CircleGeometry(m.radius, 48), see(COLOR.target, 0.25));
      const edge = new THREE.Mesh(new THREE.RingGeometry(m.radius - 0.08, m.radius, 48), see(COLOR.target, 0.9));
      for (const o of [fill, edge]) o.rotation.x = -Math.PI / 2;
      g.add(fill, edge);
      g.position.set(m.at.x, m.at.y + LIFT, m.at.z);
      return g;
    }
    case 'line': {
      const dx = m.to.x - m.from.x;
      const dz = m.to.z - m.from.z;
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.15, Math.hypot(dx, dz)), see(COLOR.line, 0.85));
      strip.rotation.order = 'YXZ'; // lay it flat (length along −z), then turn it to the line's direction
      strip.rotation.set(-Math.PI / 2, -Math.atan2(dx, -dz), 0);
      strip.position.set((m.from.x + m.to.x) / 2, LIFT, (m.from.z + m.to.z) / 2);
      return strip;
    }
    case 'band': {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(m.radius, m.radius, m.high - m.low, 48, 1, true), see(COLOR.band, 0.18));
      band.position.set(m.at.x, (m.low + m.high) / 2, m.at.z);
      band.layers.set(DRONE_LAYER); // external view only: the goggle would sit inside it
      return band;
    }
    case 'gate': {
      const g = new THREE.Group();
      const mat = see(COLOR.gate, 0.9);
      const bar = (w: number, h: number, x: number, y: number) => {
        const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.1), mat);
        b.position.set(x, y, 0);
        g.add(b);
      };
      const half = m.width / 2;
      bar(0.12, m.high, -half, m.high / 2); // posts from the ground
      bar(0.12, m.high, half, m.high / 2);
      bar(m.width, 0.12, 0, m.high); // top
      bar(m.width, 0.06, 0, m.low); // bottom of the opening
      g.position.set(m.at.x, 0, m.at.z);
      g.rotation.y = -m.dirDeg * DEG; // face along the direction of travel
      return g;
    }
    case 'ring': {
      // Drawn on the ground: in the air the goggle would fly inside it. The height is in the band/checks.
      const ring = new THREE.Mesh(new THREE.RingGeometry(m.radius - 0.1, m.radius + 0.1, 128), see(COLOR.ring, 0.8));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(m.center.x, LIFT, m.center.z);
      return ring;
    }
  }
}

/** The drill's course in the scene; rebuilt only when the course changes. Seen by both cameras. */
export class CourseView {
  readonly group = new THREE.Group();
  private shown: readonly Mark[] | null = null;

  update(course: { marks: readonly Mark[]; origin: Vec3 } | null): void {
    if ((course?.marks ?? null) === this.shown) return;
    this.shown = course?.marks ?? null;
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      child.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
    }
    if (!course) return;
    this.group.position.set(course.origin.x, course.origin.y, course.origin.z);
    for (const m of course.marks) this.group.add(build(m));
  }
}
