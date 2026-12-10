import { Color3 } from '@babylonjs/core';
import { GRAVITY, maxThrustN, type DroneSpec } from '../config/drone';
import { rotate } from '../math/quat';
import { length, vec3 } from '../math/vec3';
import type { FlightSample } from '../sim/sample';
import { hsl } from './bjs';

export const TRAIL_COLOR_BY = ['phase', 'speed', 'throttle', 'thrust'] as const;
export type TrailColorBy = (typeof TRAIL_COLOR_BY)[number];

/** Trail colour per phase (spec: 依階段分色). Shared with the timeline strip. */
export const PHASE_COLOR: Record<string, string> = {
  free: '#4fc3f7', held: '#9e9e9e', prep: '#66bb6a', entry: '#3d5afe', rotate: '#ef5350', recover: '#ab47bc', done: '#26a69a', failed: '#ff1744',
};

const SPEED_FULL = 20; // m/s shown as the hottest colour [GUESS: typical freestyle speeds]
/** blue → red。原作在線性色彩空間做 HSL（Three.js 的工作色彩空間），這裡同樣。 */
const ramp = (out: Color3, v: number) => out.copyFrom(hsl((1 - Math.max(0, Math.min(1, v))) * 0.66, 0.9, 0.55));

/** Colour of one trail point for the chosen variable (written into `out`, linear). */
export function trailColor(s: FlightSample, by: TrailColorBy, drone: DroneSpec, out: Color3): Color3 {
  switch (by) {
    case 'phase':
      return out.copyFrom(Color3.FromHexString(PHASE_COLOR[s.phase] ?? PHASE_COLOR.free!).toLinearSpace());
    case 'speed':
      return ramp(out, length(s.state.vel) / SPEED_FULL);
    case 'throttle':
      return ramp(out, s.input.throttle);
    case 'thrust': {
      // Red: thrust pushes down; orange→green: share of the weight it holds up.
      const up = rotate(s.state.q, vec3(0, s.thrust, 0)).y;
      if (up < 0) return out.copyFrom(Color3.FromHexString('#ff1744').toLinearSpace());
      return out.copyFrom(hsl(Math.min(1, up / (drone.massKg * GRAVITY)) * 0.33, 0.9, 0.5));
    }
  }
}

export const thrustShare = (s: FlightSample, drone: DroneSpec): number => s.thrust / maxThrustN(drone);
