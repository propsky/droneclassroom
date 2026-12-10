import * as THREE from 'three';
import { rotate } from '../math/quat';
import { vec3 } from '../math/vec3';
import type { FlightSample } from '../sim/sample';
import { DRONE_LAYER } from './drone-mesh';

const EVERY_MS = 200;
const MAX_ARROWS = 800;
export const HEADING_COLOR = '#ffd600'; // yellow = nose direction, everywhere

/** Small yellow arrows along the trail every 0.2 s, pointing where the nose pointed. */
export class HeadingTicks {
  private readonly positions = new Float32Array(MAX_ARROWS * 3 * 2 * 3); // 3 segments (shaft + 2 head) per arrow
  private readonly geometry = new THREE.BufferGeometry();
  readonly lines = new THREE.LineSegments(this.geometry, new THREE.LineBasicMaterial({ color: HEADING_COLOR }));

  constructor() {
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.lines.frustumCulled = false;
    this.lines.layers.set(DRONE_LAYER);
  }

  update(samples: readonly FlightSample[], visible: boolean, scale: number): void {
    this.lines.visible = visible;
    if (!visible) return;
    let n = 0;
    let next = -Infinity;
    const len = 0.3 * scale;
    for (const s of samples) {
      if (s.t < next || n >= MAX_ARROWS) continue;
      next = s.t + EVERY_MS;
      const { pos, q } = s.state;
      const nose = rotate(q, vec3(0, 0, -1));
      const right = rotate(q, vec3(1, 0, 0));
      const tip = [pos.x + nose.x * len, pos.y + nose.y * len, pos.z + nose.z * len];
      const back = (side: number) => [tip[0]! - nose.x * len * 0.35 + right.x * side * len * 0.2, tip[1]! - nose.y * len * 0.35 + right.y * side * len * 0.2, tip[2]! - nose.z * len * 0.35 + right.z * side * len * 0.2];
      this.positions.set([pos.x, pos.y, pos.z, ...tip, ...tip, ...back(1), ...tip, ...back(-1)], n * 18);
      n++;
    }
    this.geometry.attributes.position!.needsUpdate = true;
    this.geometry.setDrawRange(0, n * 6);
  }
}
