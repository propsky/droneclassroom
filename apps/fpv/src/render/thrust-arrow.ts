import type { Scene } from '@babylonjs/core';
import { maxThrustN, type DroneSpec } from '../config/drone';
import { rotate } from '../math/quat';
import { vec3 } from '../math/vec3';
import type { FlightSample } from '../sim/sample';
import { Arrow } from './arrow';

const UP_COLOR = '#ffffff';
const DOWN_COLOR = '#4a4a4a'; // vertical component pointing down: throttle is pushing the craft down (dark grey: red is the left motor)

/** Thrust along body up; length ∝ thrust; white, dark grey when its vertical component points down. */
export class ThrustArrow {
  readonly arrow: Arrow;

  constructor(scene: Scene, private readonly drone: DroneSpec) {
    this.arrow = new Arrow(scene, 'thrust-arrow', UP_COLOR);
  }

  update(s: FlightSample, scale: number): void {
    const dir = rotate(s.state.q, vec3(0, 1, 0));
    const visible = s.thrust > 0.01;
    this.arrow.setVisible(visible);
    if (!visible) return;
    const len = (0.15 + (0.75 * s.thrust) / maxThrustN(this.drone)) * scale;
    this.arrow.set(s.state.pos, dir, len, 0.12 * scale, 0.07 * scale);
    this.arrow.setColor(dir.y < 0 ? DOWN_COLOR : UP_COLOR);
  }
}
