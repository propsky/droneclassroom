import { t } from '../i18n/i18n';
import { hoverThrottle, thrustN, type DroneSpec } from '../config/drone';
import type { ControlFrame } from '../input/types';
import type { DroneState } from '../physics/state';
import { assistedCommand, isAssisted, NO_HOLD, type AssistMemory } from './assisted';
import { levelRates } from './level';
import type { Command } from '../physics/step';
import { rateTarget, type RateProfile } from './rates';
import { stickFor, throttleCurve, type ThrottleSettings } from './throttle';

export interface FcSettings {
  rates: RateProfile;
  throttle: ThrottleSettings;
}

/**
 * Flight-controller layer: sticks (+ attitude for the self-levelling modes, + position and speed for
 * the assisted P / A modes) → angular-rate target and total thrust. The flight mode comes from the frame.
 * Disarmed = no thrust. `memory` is what the assisted modes hold (spot, height); pass back the returned one.
 */
export function command(frame: ControlFrame, fc: FcSettings, drone: DroneSpec, s: DroneState, memory: AssistMemory = NO_HOLD): Command & { memory: AssistMemory } {
  if (isAssisted(frame.mode)) return { ...assistedCommand(frame, frame.mode, s, drone, fc.rates, memory), armed: frame.arm };
  return {
    armed: frame.arm,
    rateTarget: frame.mode === 'acro' ? rateTarget(frame, fc.rates) : levelRates(frame, s.q, fc.rates, frame.mode),
    thrust: frame.arm ? thrustN(drone, throttleCurve(frame.throttle, fc.throttle)) : 0,
    memory: NO_HOLD,
  };
}

/** Throttle stick that hovers when level, after the throttle curve. */
export function hoverStick(fc: FcSettings, drone: DroneSpec): number {
  const stick = stickFor(hoverThrottle(drone), fc.throttle);
  if (stick === null) throw new Error(t('throttle.cannotHover'));
  return stick;
}
