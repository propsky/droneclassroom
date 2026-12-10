import * as THREE from 'three';
import { DEFAULT_DRONE } from '../config/drone';
import { rotate } from '../math/quat';
import { add, vec3 } from '../math/vec3';
import type { FlightSample } from '../sim/sample';
import { DRONE_LAYER } from './drone-mesh';
import { circleProfile, TubeTrail } from './tube-trail';

/** Front-left red, front-right green (navigation-light convention). Rear motors left out on purpose. */
export const MOTOR_COLOR = { frontLeft: '#ff1744', frontRight: '#00e676' } as const;
const K = DEFAULT_DRONE.wheelbaseMm / 1000 / 2 / Math.SQRT2; // motor offset along x and z (same as the mesh)
const OFFSETS = [vec3(-K, 0.012, -K), vec3(K, 0.012, -K)] as const;
const TUBE_RADIUS_M = 0.008; // × drone display scale: thin tubes, thicker than 1-px lines

/**
 * Paths of the two front motors next to the centre pipe. With the centre they fix the attitude
 * whichever way the craft moves; an in-place flip draws two circles.
 */
export class MotorTrails {
  readonly group = new THREE.Group();
  private readonly tubes = [MOTOR_COLOR.frontLeft, MOTOR_COLOR.frontRight].map((color) => new TubeTrail(circleProfile(5), new THREE.MeshLambertMaterial({ color })));
  private first: FlightSample | null = null;
  private generation = 0;

  constructor() {
    for (const t of this.tubes) {
      t.mesh.layers.set(DRONE_LAYER);
      this.group.add(t.mesh);
    }
  }

  update(samples: readonly FlightSample[], scale: number): void {
    if (samples[0] !== this.first) this.generation++;
    this.first = samples[0] ?? null;
    this.tubes.forEach((tube, m) => {
      const o = OFFSETS[m]!;
      tube.update(samples.length, (i) => {
        const { pos, q } = samples[i]!.state;
        return add(pos, rotate(q, vec3(o.x * scale, o.y * scale, o.z * scale)));
      }, TUBE_RADIUS_M * scale, `${this.generation}:${scale}`);
    });
  }
}
