import type { ControlFrame } from '../input/types';
import { rotate, tiltDeg, type Quat } from '../math/quat';
import { DEG, vec3, type Vec3 } from '../math/vec3';
import { axisRate, maxRate, type RateProfile } from './rates';

/** Easiest first (the difficulty stars), so the menu and the M key step up in difficulty. */
export const FLIGHT_MODES = ['dji-p', 'dji-s', 'dji-a', 'angle', 'horizon', 'acro'] as const;
export type FlightMode = (typeof FLIGHT_MODES)[number];
export const FLIGHT_MODE_LABEL: Record<FlightMode, string> = { acro: 'Acro', angle: 'Angle', horizon: 'Horizon', 'dji-p': 'DJI P', 'dji-s': 'DJI S', 'dji-a': 'DJI A' };

export const ANGLE_LIMIT_DEG = 60; // full stick tilt in Angle mode (Betaflight default angle_limit 60)
export const LEVEL_GAIN = 10; // deg/s of correction per deg of attitude error [GUESS: settles in ~0.1 s]
/** Horizon: full self-level up to 90° tilt, fading out by 135° so a flip is not fought half-way. [GUESS] */
export const HORIZON_FADE_DEG = [90, 135] as const;

/** Roll and pitch angles in pilot sign (roll right +, nose down +), deg. */
export function attitudeDeg(q: Quat): { roll: number; pitch: number } {
  const up = rotate({ w: q.w, x: -q.x, y: -q.y, z: -q.z }, vec3(0, 1, 0)); // world up in body axes
  return { roll: Math.atan2(-up.x, up.y) / DEG, pitch: Math.atan2(up.z, up.y) / DEG };
}

const clamp = (v: number, lim: number) => Math.max(-lim, Math.min(lim, v));

/**
 * Self-levelling modes → body rate target (rad/s). Yaw is always a rate, as in Acro.
 * Angle: the stick sets a tilt angle (±60°) and the craft is driven toward it; it cannot flip.
 * Horizon: Acro rates plus a levelling pull that weakens as the stick moves out and as the
 * craft goes past 90°, so centred sticks level it and full stick still flips.
 * Simplified own design, not Betaflight's exact algorithm.
 */
export function levelRates(frame: ControlFrame, q: Quat, rates: RateProfile, mode: 'angle' | 'horizon'): Vec3 {
  const att = attitudeDeg(q);
  const yaw = axisRate(frame.yaw, rates, 'yaw');
  let roll: number;
  let pitch: number;
  if (mode === 'angle') {
    roll = LEVEL_GAIN * (frame.roll * ANGLE_LIMIT_DEG - att.roll);
    pitch = LEVEL_GAIN * (frame.pitch * ANGLE_LIMIT_DEG - att.pitch);
  } else {
    const [full, none] = HORIZON_FADE_DEG;
    const upright = Math.max(0, Math.min(1, (none - tiltDeg(q)) / (none - full)));
    const strength = (1 - Math.max(Math.abs(frame.roll), Math.abs(frame.pitch))) * upright;
    roll = axisRate(frame.roll, rates, 'roll') - strength * LEVEL_GAIN * att.roll;
    pitch = axisRate(frame.pitch, rates, 'pitch') - strength * LEVEL_GAIN * att.pitch;
  }
  roll = clamp(roll, maxRate(rates, 'roll'));
  pitch = clamp(pitch, maxRate(rates, 'pitch'));
  return { x: -pitch * DEG, y: -yaw * DEG, z: -roll * DEG };
}
