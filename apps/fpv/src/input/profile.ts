import { STICK_CHANNELS, type StickChannel } from './types';
import { FLIGHT_MODES, type FlightMode } from '../fc/level';

export const PROFILE_VERSION = 1;
export const MIN_RANGE = 0.5; // raw units; smaller travel means the axis was not really moved
export const MAX_DEADZONE = 0.5;

export interface AxisCal {
  index: number;
  min: number;
  center: number; // ignored for throttle (throttle has no centre)
  max: number;
  inverted: boolean;
}

export type ArmBinding =
  | { kind: 'button'; index: number; onPressed: boolean }
  | { kind: 'axis'; index: number; threshold: number; onAbove: boolean };

export interface AxisRange {
  min: number;
  center: number; // resting value recorded in the "centre" step
  max: number;
}

/** CREAFLY：飛控模式三段開關（像 Betaflight 的 Modes 分頁）：撥桿在下／中／上各切到一種模式。 */
export interface ModeSwitch {
  index: number; // 原始軸（不能是搖桿那四軸）
  modes: [FlightMode, FlightMode, FlightMode]; // 下、中、上
}

/** 新指派時的預設：自穩／半自穩／手動（Betaflight 常見的三段）。 */
export const DEFAULT_SWITCH_MODES: ModeSwitch['modes'] = ['angle', 'horizon', 'acro'];

export interface Profile {
  version: typeof PROFILE_VERSION;
  deviceId: string;
  axisRanges: AxisRange[]; // every raw axis, so channels can be reassigned without recalibrating
  channels: Record<StickChannel, AxisCal>;
  arm?: ArmBinding; // optional: without it the pilot arms with the keyboard (Space)
  pause?: ArmBinding; // optional radio control for pause (switch = hold, button = toggle)
  reset?: ArmBinding; // optional radio control for reset (fires when it turns on)
  deadzone: number; // 0..MAX_DEADZONE, not applied to throttle
  modeSwitch?: ModeSwitch; // CREAFLY：optional flight-mode switch
  turtle?: ArmBinding; // CREAFLY：optional turtle (flip over after crash) switch
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isIndex = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function axisError(name: StickChannel, v: unknown): string | null {
  if (!isObj(v)) return `${name}: missing`;
  if (!isIndex(v.index)) return `${name}: invalid axis index`;
  if (!isNum(v.min) || !isNum(v.center) || !isNum(v.max)) return `${name}: invalid range`;
  if (typeof v.inverted !== 'boolean') return `${name}: invalid inverted flag`;
  if (v.max - v.min < MIN_RANGE) return `${name}: travel too small`;
  if (name !== 'throttle' && !(v.min < v.center && v.center < v.max)) {
    return `${name}: centre outside range`;
  }
  return null;
}

function bindingError(name: string, v: unknown): string | null {
  if (!isObj(v) || !isIndex(v.index)) return `${name}: invalid binding`;
  if (v.kind === 'button') return typeof v.onPressed === 'boolean' ? null : `${name}: invalid button state`;
  if (v.kind === 'axis') {
    return isNum(v.threshold) && typeof v.onAbove === 'boolean' ? null : `${name}: invalid axis threshold`;
  }
  return `${name}: unknown kind`;
}

const sameInput = (a: ArmBinding, b: ArmBinding) => a.kind === b.kind && a.index === b.index;

/** Returns the profile when valid, or a human-readable reason it is not. */
export function validateProfile(value: unknown): Profile | string {
  if (!isObj(value)) return 'profile is not an object';
  if (value.version !== PROFILE_VERSION) return `unsupported version ${String(value.version)}`;
  if (typeof value.deviceId !== 'string' || !value.deviceId) return 'missing deviceId';
  if (!isNum(value.deadzone) || value.deadzone < 0 || value.deadzone > MAX_DEADZONE) {
    return 'invalid deadzone';
  }
  const ranges = value.axisRanges;
  if (!Array.isArray(ranges)) return 'missing axisRanges';
  if (!ranges.every((r) => isObj(r) && isNum(r.min) && isNum(r.center) && isNum(r.max))) {
    return 'invalid axisRanges';
  }
  const channels = value.channels;
  if (!isObj(channels)) return 'missing channels';
  for (const name of STICK_CHANNELS) {
    const error = axisError(name, channels[name]);
    if (error) return error;
  }
  const indices = STICK_CHANNELS.map((n) => (channels[n] as AxisCal).index);
  if (new Set(indices).size !== indices.length) return 'two channels share one axis';
  const bound: [string, ArmBinding][] = [];
  for (const name of ['arm', 'pause', 'reset', 'turtle'] as const) {
    if (value[name] === undefined) continue; // all three are optional (no arm: keyboard Space arms)
    const problem = bindingError(name, value[name]);
    if (problem) return problem;
    const b = value[name] as ArmBinding;
    if (b.kind === 'axis' && indices.includes(b.index)) return `${name} uses a stick axis`;
    const clash = bound.find(([, other]) => sameInput(other, b));
    if (clash) return `${name} uses the same input as ${clash[0]}`;
    bound.push([name, b]);
  }
  if (value.modeSwitch !== undefined) {
    const m = value.modeSwitch;
    if (!isObj(m) || !isIndex(m.index)) return 'modeSwitch: invalid axis';
    if (!Array.isArray(m.modes) || m.modes.length !== 3 || !m.modes.every((x) => (FLIGHT_MODES as readonly unknown[]).includes(x))) return 'modeSwitch: invalid modes';
    if (indices.includes(m.index)) return 'modeSwitch uses a stick axis';
    const clash = bound.find(([, other]) => other.kind === 'axis' && other.index === m.index);
    if (clash) return `modeSwitch uses the same input as ${clash[0]}`;
  }
  return value as unknown as Profile;
}

/** Applies a user edit (axis reassignment / inversion) and re-validates. */
export function withChannel(
  profile: Profile,
  name: StickChannel,
  change: Partial<Pick<AxisCal, 'index' | 'inverted'>>,
): Profile | string {
  const current = profile.channels[name];
  const index = change.index ?? current.index;
  const range = index === current.index ? current : profile.axisRanges[index];
  if (!range) return `${name}: axis ${index} has no recorded range; recalibrate`;
  const next: Profile = {
    ...profile,
    channels: {
      ...profile.channels,
      [name]: {
        index,
        min: range.min,
        center: range.center,
        max: range.max,
        inverted: change.inverted ?? current.inverted,
      },
    },
  };
  return validateProfile(next);
}
