import * as THREE from 'three';
import { DEFAULT_DRONE, maxThrustN } from '../config/drone';
import { rotate } from '../math/quat';
import { vec3 } from '../math/vec3';
import type { FlightSample } from '../sim/sample';
import { DRONE_LAYER } from './drone-mesh';

const EVERY_MS = 100;
const MAX_TICKS = 1_500;
const UP = new THREE.Color('#ffffff');
const DOWN = new THREE.Color('#4a4a4a'); // dark grey, so it never reads as the red motor trail

/** Thrust direction every 0.1 s along the trail: length ∝ thrust; white, dark grey when pointing down. */
export class ThrustTicks {
  private readonly positions = new Float32Array(MAX_TICKS * 2 * 3);
  private readonly colors = new Float32Array(MAX_TICKS * 2 * 3);
  private readonly geometry = new THREE.BufferGeometry();
  readonly lines = new THREE.LineSegments(this.geometry, new THREE.LineBasicMaterial({ vertexColors: true }));

  constructor() {
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.lines.frustumCulled = false;
    this.lines.layers.set(DRONE_LAYER);
  }

  update(samples: readonly FlightSample[], visible: boolean, scale: number): void {
    this.lines.visible = visible;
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
      this.positions.set([p.x, p.y, p.z, p.x + dir.x * len, p.y + dir.y * len, p.z + dir.z * len], n * 6);
      const c = dir.y < 0 ? DOWN : UP;
      this.colors.set([c.r, c.g, c.b, c.r, c.g, c.b], n * 6);
      n++;
    }
    this.geometry.attributes.position!.needsUpdate = true;
    this.geometry.attributes.color!.needsUpdate = true;
    this.geometry.setDrawRange(0, n * 2);
  }
}
