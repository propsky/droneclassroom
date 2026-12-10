import type { Scene } from '@babylonjs/core';
import { rotate } from '../math/quat';
import { vec3 } from '../math/vec3';
import type { FlightSample } from '../sim/sample';
import { Segments } from './segments';

const EVERY_MS = 200;
const MAX_ARROWS = 800;
export const HEADING_COLOR = '#ffd600'; // yellow = nose direction, everywhere

/** Small yellow arrows along the trail every 0.2 s, pointing where the nose pointed. */
export class HeadingTicks {
  readonly lines: Segments;

  constructor(scene: Scene) {
    this.lines = new Segments(scene, 'heading-ticks', MAX_ARROWS * 3, HEADING_COLOR); // 3 segments (shaft + 2 head) per arrow
  }

  update(samples: readonly FlightSample[], visible: boolean, scale: number): void {
    this.lines.setVisible(visible);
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
      const tip = [pos.x + nose.x * len, pos.y + nose.y * len, pos.z + nose.z * len] as const;
      const back = (side: number) => [tip[0] - nose.x * len * 0.35 + right.x * side * len * 0.2, tip[1] - nose.y * len * 0.35 + right.y * side * len * 0.2, tip[2] - nose.z * len * 0.35 + right.z * side * len * 0.2] as const;
      this.lines.set(n * 3, [pos.x, pos.y, pos.z], tip);
      this.lines.set(n * 3 + 1, tip, back(1));
      this.lines.set(n * 3 + 2, tip, back(-1));
      n++;
    }
    this.lines.commit(n * 3);
  }
}
