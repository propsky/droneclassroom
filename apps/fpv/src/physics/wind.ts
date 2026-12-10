import { vec3, type Vec3 } from '../math/vec3';

/**
 * Wind as the velocity of the air. `from` is where it blows from, seen from the start (facing
 * forward): head = from ahead, tail = from behind. Gusts vary the speed smoothly and
 * deterministically with time, so a flight replays the same way.
 */
export const WIND_FROM = ['head', 'tail', 'left', 'right'] as const;
export type WindFrom = (typeof WIND_FROM)[number];
export interface Wind { speed: number; from: WindFrom; gust: boolean } // speed in m/s

export const NO_WIND: Wind = { speed: 0, from: 'head', gust: false };
const GUST = 0.35; // gusts swing the speed by up to ±35 % [GUESS]

/** Air velocity at time `tMs`, world frame (forward = −z, right = +x). */
export function windAt(w: Wind, tMs: number): Vec3 {
  if (w.speed <= 0) return vec3(0, 0, 0);
  const t = tMs / 1000;
  const speed = w.speed * (w.gust ? 1 + GUST * (0.6 * Math.sin((2 * Math.PI * t) / 4.1) + 0.4 * Math.sin((2 * Math.PI * t) / 1.7 + 1)) : 1);
  const blowing = { head: vec3(0, 0, 1), tail: vec3(0, 0, -1), left: vec3(1, 0, 0), right: vec3(-1, 0, 0) }[w.from]; // towards
  return vec3(blowing.x * speed, 0, blowing.z * speed);
}
