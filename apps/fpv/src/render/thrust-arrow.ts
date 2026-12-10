import * as THREE from 'three';
import { maxThrustN, type DroneSpec } from '../config/drone';
import { rotate } from '../math/quat';
import { vec3 } from '../math/vec3';
import type { FlightSample } from '../sim/sample';
import { DRONE_LAYER } from './drone-mesh';

const UP_COLOR = '#ffffff';
const DOWN_COLOR = '#4a4a4a'; // vertical component pointing down: throttle is pushing the craft down (dark grey: red is the left motor)

/** Thrust along body up; length ∝ thrust; white, dark grey when its vertical component points down. */
export class ThrustArrow {
  readonly arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 1, UP_COLOR, 0.12, 0.07);

  constructor(private readonly drone: DroneSpec) {
    this.arrow.traverse((o) => o.layers.set(DRONE_LAYER));
  }

  update(s: FlightSample, scale: number): void {
    const dir = rotate(s.state.q, vec3(0, 1, 0));
    this.arrow.visible = s.thrust > 0.01;
    if (!this.arrow.visible) return;
    const len = (0.15 + (0.75 * s.thrust) / maxThrustN(this.drone)) * scale;
    this.arrow.position.set(s.state.pos.x, s.state.pos.y, s.state.pos.z);
    this.arrow.setDirection(new THREE.Vector3(dir.x, dir.y, dir.z));
    this.arrow.setLength(len, 0.12 * scale, 0.07 * scale);
    this.arrow.setColor(dir.y < 0 ? DOWN_COLOR : UP_COLOR);
  }
}
