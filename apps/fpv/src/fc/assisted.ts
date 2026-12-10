import { GRAVITY, maxThrustN, type DroneSpec } from '../config/drone';
import type { ControlFrame } from '../input/types';
import { rotate } from '../math/quat';
import { DEG, vec3 } from '../math/vec3';
import type { Command } from '../physics/step';
import type { DroneState } from '../physics/state';
import { attitudeDeg, LEVEL_GAIN } from './level';
import { maxRate, type RateProfile } from './rates';

/**
 * Camera-drone style assisted modes (own simplified design in the spirit of DJI's modes, not DJI code):
 * - P (positioning) and S (sport): roll/pitch stick = ground speed along / across the nose; centred sticks brake
 *   and hold the spot. S is P with a higher top speed and a steeper tilt.
 * - A (attitude): roll/pitch stick = tilt angle, no position hold, so the craft coasts and drifts with the wind.
 * All: throttle stick centre = hold altitude, up / down = climb / sink rate; yaw stick = yaw rate. None can flip.
 */
export type AssistedMode = 'dji-p' | 'dji-s' | 'dji-a';
export const ASSISTED_MODES: readonly AssistedMode[] = ['dji-p', 'dji-s', 'dji-a'];
export const isAssisted = (mode: ControlFrame['mode']): mode is AssistedMode => (ASSISTED_MODES as readonly string[]).includes(mode);

/**
 * Per mode: top ground speed at full stick (m/s; A has none) and the total tilt limit in any direction.
 * Speeds follow DJI FPV's N (54 km/h) and S (97 km/h) modes [UNVERIFIED: recalled, not checked]. This FPV
 * airframe has more drag than DJI's, so it tilts further for the same speed: ~59° for 54 km/h, ~77° for 97 km/h.
 */
export const MODE_LIMITS: Record<AssistedMode, { speed: number | null; tiltDeg: number }> = {
  'dji-p': { speed: 54 / 3.6, tiltDeg: 65 },
  'dji-s': { speed: 97 / 3.6, tiltDeg: 82 },
  'dji-a': { speed: null, tiltDeg: 65 }, // same tilt as P
};

export const ASSIST = {
  climb: 4, // m/s full throttle up [GUESS]
  sink: 3, // m/s full throttle down [GUESS]
  sinkPerMetre: 1, // sink limited to this × height near the ground (soft landing under the 3 m/s crash speed)
  minSink: 0.6, // m/s still allowed right above the ground
  yawDegS: 90, // deg/s full yaw stick [GUESS]
  deadband: 0.05, // stick fraction treated as centred
  speedGain: 3, // 1/s, ground-speed error → acceleration
  holdGain: 1.2, // 1/s, distance from the hold point → speed back to it
  climbGain: 4, // 1/s, climb-rate error → vertical acceleration
  altitudeGain: 1.5, // 1/s, height error → climb rate back
  captureSpeed: 0.5, // m/s, below this a released stick takes the current spot / height as the hold point
} as const;

/** What the flight controller remembers between steps: the spot (P) and height (P, A) it holds. */
export interface AssistMemory {
  spot: { x: number; z: number } | null;
  height: number | null;
}
export const NO_HOLD: AssistMemory = { spot: null, height: null };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** Stick past the deadband, rescaled to -1..1. */
const live = (v: number) => (Math.abs(v) <= ASSIST.deadband ? 0 : (v - Math.sign(v) * ASSIST.deadband) / (1 - ASSIST.deadband));

/** Nose direction on the ground (unit, world XZ) and the matching right-hand direction. */
function heading(s: DroneState): { fx: number; fz: number; rx: number; rz: number } {
  const f = rotate(s.q, vec3(0, 0, -1));
  const n = Math.hypot(f.x, f.z) || 1;
  const [fx, fz] = [f.x / n, f.z / n];
  return { fx, fz, rx: -fz, rz: fx };
}

/** Climb-rate target from the throttle stick (centre holds the height); also returns the updated hold height. */
function vertical(frame: ControlFrame, s: DroneState, held: number | null): { vy: number; height: number | null } {
  const stick = live(frame.throttle * 2 - 1);
  const sink = Math.min(ASSIST.sink, Math.max(ASSIST.minSink, s.pos.y * ASSIST.sinkPerMetre));
  if (stick !== 0) return { vy: stick > 0 ? stick * ASSIST.climb : stick * sink, height: null };
  const height = held ?? (Math.abs(s.vel.y) < ASSIST.captureSpeed ? s.pos.y : null);
  return { vy: height === null ? 0 : clamp(ASSIST.altitudeGain * (height - s.pos.y), -sink, ASSIST.climb), height };
}

/**
 * P mode: ground-speed target from the sticks, or back to the held spot; returns the wanted acceleration:
 * the speed error plus the push that cancels the craft's own drag at the target speed (feed-forward).
 */
function positioning(frame: ControlFrame, s: DroneState, drone: DroneSpec, held: AssistMemory['spot'], top: number): { ax: number; az: number; spot: AssistMemory['spot'] } {
  const h = heading(s);
  const [fwd, right] = [live(frame.pitch), live(frame.roll)];
  const corner = top / Math.max(1, Math.hypot(fwd, right)); // a stick corner gives the same top speed as full stick
  let vx = (h.fx * fwd + h.rx * right) * corner;
  let vz = (h.fz * fwd + h.rz * right) * corner;
  let spot: AssistMemory['spot'] = null;
  if (fwd === 0 && right === 0) {
    spot = held ?? (Math.hypot(s.vel.x, s.vel.z) < ASSIST.captureSpeed ? { x: s.pos.x, z: s.pos.z } : null);
    if (spot) {
      vx = ASSIST.holdGain * (spot.x - s.pos.x);
      vz = ASSIST.holdGain * (spot.z - s.pos.z);
      const n = Math.hypot(vx, vz);
      if (n > top) [vx, vz] = [(vx / n) * top, (vz / n) * top];
    }
  }
  const drag = (drone.linearDrag + drone.dragCoeff * Math.hypot(vx, vz)) / drone.massKg; // per m/s, still air
  return { ax: ASSIST.speedGain * (vx - s.vel.x) + drag * vx, az: ASSIST.speedGain * (vz - s.vel.z) + drag * vz, spot };
}

const HEIGHT_MARGIN = 1.15; // thrust kept over the weight at the steepest tilt, so the height still holds

/** Steepest tilt (deg) at which full thrust still holds the height with a margin. */
export function holdableTiltDeg(drone: DroneSpec): number {
  return Math.acos(Math.min(1, (HEIGHT_MARGIN * drone.massKg * GRAVITY) / maxThrustN(drone))) / DEG;
}

/** P / S / A mode → body rate target and thrust (N), plus the hold memory for the next step. */
export function assistedCommand(frame: ControlFrame, mode: AssistedMode, s: DroneState, drone: DroneSpec, rates: RateProfile, memory: AssistMemory): Command & { memory: AssistMemory } {
  const { speed: top, tiltDeg } = MODE_LIMITS[mode];
  const lim = Math.min(tiltDeg, holdableTiltDeg(drone)); // a weak craft tilts less (and so flies slower)
  let rollDeg: number;
  let pitchDeg: number;
  let spot: AssistMemory['spot'] = null;
  if (top !== null) {
    const p = positioning(frame, s, drone, memory.spot, top);
    const h = heading(s);
    const most = GRAVITY * Math.tan(lim * DEG); // the steepest tilt's horizontal acceleration
    const k = Math.min(1, most / (Math.hypot(p.ax, p.az) || 1));
    const fwd = (p.ax * h.fx + p.az * h.fz) * k;
    const right = (p.ax * h.rx + p.az * h.rz) * k;
    pitchDeg = Math.atan2(fwd, GRAVITY) / DEG;
    rollDeg = Math.atan2(right, GRAVITY) / DEG;
    spot = p.spot;
  } else {
    const [fwd, right] = [live(frame.pitch), live(frame.roll)];
    const k = lim / Math.max(1, Math.hypot(fwd, right)); // stick corners give the same tilt as full stick
    pitchDeg = fwd * k;
    rollDeg = right * k;
  }
  const v = vertical(frame, s, memory.height);
  const att = attitudeDeg(s.q);
  const roll = clamp(LEVEL_GAIN * (rollDeg - att.roll), -maxRate(rates, 'roll'), maxRate(rates, 'roll'));
  const pitch = clamp(LEVEL_GAIN * (pitchDeg - att.pitch), -maxRate(rates, 'pitch'), maxRate(rates, 'pitch'));
  const yaw = live(frame.yaw) * ASSIST.yawDegS;
  const up = rotate(s.q, vec3(0, 1, 0)).y; // cos(tilt): thrust is raised so the vertical part still holds the height
  const ay = ASSIST.climbGain * (v.vy - s.vel.y);
  const steepest = Math.cos(Math.min(lim + 5, 85) * DEG); // past the limit (a gust, a hit) do not chase the height with ever more thrust
  const thrust = frame.arm ? clamp((drone.massKg * (GRAVITY + ay)) / Math.max(up, steepest), 0, maxThrustN(drone)) : 0;
  return {
    rateTarget: { x: -pitch * DEG, y: -yaw * DEG, z: -roll * DEG },
    thrust,
    memory: frame.arm ? { spot, height: v.height } : NO_HOLD,
  };
}
