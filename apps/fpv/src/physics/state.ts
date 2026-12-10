import { IDENTITY, type Quat } from '../math/quat';
import { vec3, type Vec3 } from '../math/vec3';
import type { QuadState } from './quad';

export interface DroneState {
  pos: Vec3; // m, centre of the craft
  vel: Vec3; // m/s, world frame
  q: Quat; // body → world
  omega: Vec3; // rad/s, body frame
  landed: boolean; // resting on the floor
  crashed: boolean; // frozen until reset
  crashReason: string | null;
  /** CREAFLY：殘骸停住、擺正後看過一次上鎖：再解鎖就恢復（見 physics/wreck.ts） */
  rearm?: boolean;
  /** CREAFLY：擬真模型的馬達與 PID 狀態（原作模型沒有；見 physics/quad.ts） */
  quad?: QuadState;
}

export function restingAt(point: Vec3, radius: number, q: Quat = IDENTITY): DroneState {
  return {
    pos: { x: point.x, y: point.y + radius, z: point.z },
    vel: vec3(),
    q,
    omega: vec3(),
    landed: true,
    crashed: false,
    crashReason: null,
  };
}

/** A mid-air start (maneuver start or a practice segment taken from the demo). */
export function airborneAt(pos: Vec3, q: Quat = IDENTITY, vel: Vec3 = vec3(), omega: Vec3 = vec3()): DroneState {
  return { pos, vel, q, omega, landed: false, crashed: false, crashReason: null };
}
