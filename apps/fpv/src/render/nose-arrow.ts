import type { Scene } from '@babylonjs/core';
import { rotate } from '../math/quat';
import { vec3 } from '../math/vec3';
import type { FlightSample } from '../sim/sample';
import { Arrow } from './arrow';

const COLOR = '#ffd600'; // yellow = nose direction, same as the heading arrows on the trail
const LENGTH_M = 0.45; // × drone display scale

/** Arrow out of the nose (body −Z), so the heading stays obvious mid-flip; external views only. */
export class NoseArrow {
  readonly arrow: Arrow;

  constructor(scene: Scene) {
    this.arrow = new Arrow(scene, 'nose-arrow', COLOR);
  }

  update(s: FlightSample, visible: boolean, scale: number): void {
    this.arrow.setVisible(visible);
    if (!visible) return;
    this.arrow.set(s.state.pos, rotate(s.state.q, vec3(0, 0, -1)), LENGTH_M * scale, 0.12 * scale, 0.08 * scale);
  }
}
