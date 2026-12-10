import { TransformNode, type Scene } from '@babylonjs/core';
import { rotate } from '../math/quat';
import { add, vec3 } from '../math/vec3';
import type { FlightSample } from '../sim/sample';
import { DRONE_MASK, lit } from './bjs';
import { MOTOR_K } from './drone-mesh';
import { circleProfile, TubeTrail } from './tube-trail';

/** Front-left red, front-right green (navigation-light convention). Rear motors left out on purpose. */
export const MOTOR_COLOR = { frontLeft: '#ff1744', frontRight: '#00e676' } as const;
const OFFSETS = [vec3(-MOTOR_K, 0.012, -MOTOR_K), vec3(MOTOR_K, 0.012, -MOTOR_K)] as const;
const TUBE_RADIUS_M = 0.008; // × drone display scale: thin tubes, thicker than 1-px lines

/**
 * Paths of the two front motors next to the centre pipe. With the centre they fix the attitude
 * whichever way the craft moves; an in-place flip draws two circles.
 */
export class MotorTrails {
  readonly root: TransformNode;
  private readonly tubes: TubeTrail[];
  private first: FlightSample | null = null;
  private generation = 0;

  constructor(scene: Scene) {
    this.root = new TransformNode('motor-trails', scene);
    this.tubes = [MOTOR_COLOR.frontLeft, MOTOR_COLOR.frontRight].map((color, k) => {
      const t = new TubeTrail(scene, `motor-trail${k}`, circleProfile(5), lit(scene, `motor-trail${k}`, { color, roughness: 0.5 }));
      t.mesh.layerMask = DRONE_MASK;
      t.mesh.parent = this.root;
      return t;
    });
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
