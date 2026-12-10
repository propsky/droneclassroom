import type { ArmBinding, AxisCal, Profile } from './profile';
import type { ControlFrame, RawSample } from './types';

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

function rawAxis(raw: RawSample, index: number): number {
  const value = raw.axes[index];
  if (value === undefined || !Number.isFinite(value)) {
    throw new Error(`Device ${raw.deviceId}: axis ${index} is missing or invalid`);
  }
  return value;
}

/** Centred axis → -1..1 using separate scales below and above the centre. */
export function centredAxis(value: number, cal: AxisCal, deadzone: number): number {
  const span = value >= cal.center ? cal.max - cal.center : cal.center - cal.min;
  let x = clamp((value - cal.center) / span, -1, 1);
  if (cal.inverted) x = -x;
  const mag = Math.abs(x);
  if (mag <= deadzone) return 0;
  return (Math.sign(x) * (mag - deadzone)) / (1 - deadzone); // rescale so the end stays at ±1
}

/** Throttle → 0..1 from min to max; no centre and no deadzone. */
export function throttleAxis(value: number, cal: AxisCal): number {
  const x = clamp((value - cal.min) / (cal.max - cal.min), 0, 1);
  return cal.inverted ? 1 - x : x;
}

export function armSwitch(raw: RawSample, arm: ArmBinding): boolean {
  if (arm.kind === 'button') {
    const pressed = raw.buttons[arm.index];
    if (pressed === undefined) throw new Error(`Device ${raw.deviceId}: button ${arm.index} is missing`);
    return pressed === arm.onPressed;
  }
  const value = rawAxis(raw, arm.index);
  return arm.onAbove ? value > arm.threshold : value < arm.threshold;
}

/**
 * Calibrated frame. `arm` is the raw switch position, or `keyArm` (the keyboard's Space toggle) when
 * the profile has no arm switch; the arm gate decides if flight is allowed.
 */
export function toControlFrame(raw: RawSample, profile: Profile, t: number = raw.t, keyArm = false): ControlFrame {
  const { channels, deadzone } = profile;
  return {
    t,
    roll: centredAxis(rawAxis(raw, channels.roll.index), channels.roll, deadzone),
    pitch: centredAxis(rawAxis(raw, channels.pitch.index), channels.pitch, deadzone),
    yaw: centredAxis(rawAxis(raw, channels.yaw.index), channels.yaw, deadzone),
    throttle: throttleAxis(rawAxis(raw, channels.throttle.index), channels.throttle),
    arm: profile.arm ? armSwitch(raw, profile.arm) : keyArm,
    mode: 'acro',
  };
}
