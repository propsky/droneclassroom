import * as THREE from 'three';
import type { FlightSample } from '../sim/sample';
import { buildDrone, DRONE_LAYER } from './drone-mesh';
import { circleProfile, TubeTrail } from './tube-trail';

const COLOR = '#ffffff';
const OPACITY = 0.55;
const TUBE_RADIUS_M = 0.02; // × drone display scale

/**
 * The correct demo beside a mistake demo: its path as a pale see-through tube and a see-through
 * craft where it is now, so the two runs can be compared at every moment.
 */
export class ReferenceView {
  readonly group = new THREE.Group();
  private readonly path = new TubeTrail(circleProfile(6), new THREE.MeshBasicMaterial({ color: COLOR, transparent: true, opacity: OPACITY, depthWrite: false }));
  private readonly craft = buildDrone();
  private first: FlightSample | null = null;
  private generation = 0;

  constructor() {
    this.craft.traverse((o) => {
      if (o instanceof THREE.Mesh) o.material = new THREE.MeshBasicMaterial({ color: COLOR, transparent: true, opacity: OPACITY, depthWrite: false });
    });
    this.path.mesh.layers.set(DRONE_LAYER);
    this.group.add(this.path.mesh, this.craft);
  }

  update(samples: readonly FlightSample[] | null, scale: number): void {
    this.group.visible = !!samples?.length;
    if (!samples?.length) return;
    if (samples[0] !== this.first) this.generation++;
    this.first = samples[0]!;
    // Demo samples come every physics step (2 ms); every 4th is plenty for the tube.
    const n = Math.floor((samples.length - 1) / 4) + 1; // every index i·4 exists, so built rings never move
    this.path.update(n, (i) => samples[i * 4]!.state.pos, TUBE_RADIUS_M * scale, `${this.generation}:${scale}`);
    const { pos, q } = samples[samples.length - 1]!.state;
    this.craft.position.set(pos.x, pos.y, pos.z);
    this.craft.quaternion.set(q.x, q.y, q.z, q.w);
    this.craft.scale.setScalar(scale);
  }
}
