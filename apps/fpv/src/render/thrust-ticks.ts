import type { Scene } from '@babylonjs/core';
import { DEFAULT_DRONE, maxThrustN } from '../config/drone';
import { rotate } from '../math/quat';
import { vec3 } from '../math/vec3';
import type { FlightSample } from '../sim/sample';
import { srgb } from './bjs';
import { Segments } from './segments';

const EVERY_MS = 100;
const MAX_TICKS = 1_500;
const UP = srgb('#ffffff');
const DOWN = srgb('#4a4a4a'); // dark grey, so it never reads as the red motor trail

/** Thrust direction every 0.1 s along the trail: length ∝ thrust; white, dark grey when pointing down. */
export class ThrustTicks {
  readonly lines: Segments;

  constructor(scene: Scene) {
    this.lines = new Segments(scene, 'thrust-ticks', MAX_TICKS);
  }

  update(samples: readonly FlightSample[], visible: boolean, scale: number): void {
    this.lines.setVisible(visible);
    if (!visible) return;
    let n = 0;
    let next = -Infinity;
    for (const s of samples) {
      if (s.t < next || n >= MAX_TICKS) continue;
      next = s.t + EVERY_MS;
      if (s.thrust < 0.01) continue;
      const dir = rotate(s.state.q, vec3(0, 1, 0));
      const len = (0.08 + (0.5 * s.thrust) / maxThrustN(DEFAULT_DRONE)) * scale;
      const p = s.state.pos;
      this.lines.set(n, [p.x, p.y, p.z], [p.x + dir.x * len, p.y + dir.y * len, p.z + dir.z * len]);
      const c = dir.y < 0 ? DOWN : UP;
      this.lines.setColor(n, c.r, c.g, c.b);
      n++;
    }
    this.lines.commit(n, true);
  }
}
