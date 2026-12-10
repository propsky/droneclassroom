import { collisionRadiusM, GRAVITY, type DroneSpec } from '../config/drone';
import { integrateBody, rotate } from '../math/quat';
import { add, length, scale, sub, vec3, type Vec3 } from '../math/vec3';

const STILL_AIR = vec3(0, 0, 0);
import type { Arena } from './arena';
import { hitWhileLanded, resolveCollisions } from './collision';
import type { DroneState } from './state';

export const STEP_MS = 2; // fixed physics step (spec: ≤ 4 ms)

export interface Command {
  rateTarget: Vec3; // rad/s, body frame
  thrust: number; // N, along body +Y
  /** CREAFLY：解鎖與否（擬真模型要分「解鎖但油門零＝怠速」和「上鎖＝停轉」；沒給就看推力） */
  armed?: boolean;
}

/** One fixed step of rigid-body flight (thrust along body up, drag through the air, gravity). Pure: same inputs give the same output. */
export function step(s: DroneState, cmd: Command, drone: DroneSpec, arena: Arena, dt = STEP_MS / 1000, air: Vec3 = STILL_AIR, tMs = 0): DroneState {
  if (s.crashed) return s;
  const thrustWorld = rotate(s.q, vec3(0, cmd.thrust, 0));
  const weight = drone.massKg * GRAVITY;
  if (s.landed && thrustWorld.y <= weight) return hitWhileLanded(s, arena, collisionRadiusM(drone), tMs); // sitting on the floor (the truck can still hit it)
  const blend = 1 - Math.exp(-dt / drone.rateTimeConstantS);
  const omega = add(s.omega, scale(add(cmd.rateTarget, scale(s.omega, -1)), blend));
  const q = integrateBody(s.q, omega, dt);
  const rel = sub(s.vel, air); // drag acts on the speed through the air (wind)
  const drag = scale(rel, -(drone.linearDrag + drone.dragCoeff * length(rel)));
  const force = add(add(rotate(q, vec3(0, cmd.thrust, 0)), drag), vec3(0, -weight, 0));
  const vel = add(s.vel, scale(force, dt / drone.massKg));
  const pos = add(s.pos, scale(vel, dt));
  return resolveCollisions({ ...s, pos, vel, q, omega, landed: false }, arena, collisionRadiusM(drone), tMs);
}
