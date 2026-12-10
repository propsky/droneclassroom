import { Quaternion, TransformNode, type Scene } from '@babylonjs/core';
import type { FlightSample } from '../sim/sample';
import { DRONE_MASK, flat } from './bjs';
import { buildDrone, type DroneModel } from './drone-mesh';
import { circleProfile, TubeTrail } from './tube-trail';

const COLOR = '#ffffff';
const OPACITY = 0.55;
const TUBE_RADIUS_M = 0.02; // × drone display scale

/**
 * The correct demo beside a mistake demo: its path as a pale see-through tube and a see-through
 * craft where it is now, so the two runs can be compared at every moment.
 */
export class ReferenceView {
  readonly root: TransformNode;
  private readonly path: TubeTrail;
  private readonly craft: DroneModel;
  private first: FlightSample | null = null;
  private generation = 0;

  constructor(scene: Scene) {
    this.root = new TransformNode('reference', scene);
    const mat = flat(scene, 'reference', COLOR, { alpha: OPACITY, depthWrite: false });
    this.path = new TubeTrail(scene, 'reference-path', circleProfile(6), mat);
    this.path.mesh.layerMask = DRONE_MASK;
    this.path.mesh.parent = this.root;
    this.craft = buildDrone(scene, 'reference-craft');
    for (const m of [...this.craft.parts, ...this.craft.blades]) m.material = mat;
    for (const d of this.craft.discs) d.dispose();
    this.craft.root.rotationQuaternion = new Quaternion();
    this.craft.root.parent = this.root;
  }

  update(samples: readonly FlightSample[] | null, scale: number): void {
    this.root.setEnabled(!!samples?.length);
    if (!samples?.length) return;
    if (samples[0] !== this.first) this.generation++;
    this.first = samples[0]!;
    // Demo samples come every physics step (2 ms); every 4th is plenty for the tube.
    const n = Math.floor((samples.length - 1) / 4) + 1; // every index i·4 exists, so built rings never move
    this.path.update(n, (i) => samples[i * 4]!.state.pos, TUBE_RADIUS_M * scale, `${this.generation}:${scale}`);
    const { pos, q } = samples[samples.length - 1]!.state;
    this.craft.root.position.set(pos.x, pos.y, pos.z);
    this.craft.root.rotationQuaternion!.set(q.x, q.y, q.z, q.w);
    this.craft.root.scaling.setAll(scale);
  }
}
