import * as THREE from 'three';
import { rotate } from '../math/quat';
import { vec3 } from '../math/vec3';
import type { FlightSample } from '../sim/sample';
import { DRONE_LAYER } from './drone-mesh';

const COLOR = '#ffd600'; // yellow = nose direction, same as the heading arrows on the trail
const LENGTH_M = 0.45; // × drone display scale

/** Arrow out of the nose (body −Z), so the heading stays obvious mid-flip; external views only. */
export class NoseArrow {
  readonly arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(), LENGTH_M, COLOR, 0.12, 0.08);

  constructor() {
    this.arrow.traverse((o) => o.layers.set(DRONE_LAYER));
  }

  update(s: FlightSample, visible: boolean, scale: number): void {
    this.arrow.visible = visible;
    if (!visible) return;
    const nose = rotate(s.state.q, vec3(0, 0, -1));
    this.arrow.position.set(s.state.pos.x, s.state.pos.y, s.state.pos.z);
    this.arrow.setDirection(new THREE.Vector3(nose.x, nose.y, nose.z));
    this.arrow.setLength(LENGTH_M * scale, 0.12 * scale, 0.08 * scale);
  }
}
