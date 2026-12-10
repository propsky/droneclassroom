import { DEFAULT_RECOVERY } from '../analysis/metrics';
import type { RateAxis } from '../fc/rates';
import { BACKFLIP } from './backflip';
import { PHASE_IDS, type ManeuverDef, type MistakeDef } from './types';

/**
 * Level 2 single-axis tricks as data: an axis, a stick direction and an angle. Phase, description
 * and mistake texts come from the shared trick.* templates (empty strings here); thresholds start
 * from Backflip's and are [GUESS] until checked against real flights.
 */
interface TrickOptions {
  punch?: boolean; // short throttle punch before rotating (flips and rolls); a yaw turn stays at hover
  maxLossM?: number; // allowed height loss (longer rotations fall further)
}

function rotationTrick(id: string, name: string, axis: RateAxis, direction: 1 | -1, deg: number, o: TrickOptions = {}): ManeuverDef {
  const punch = o.punch ?? true;
  // Like Backflip, holding the throttle and braking late are real but stay within the [GUESS] loss
  // limit (fails: false: they show in the values). A yaw turn keeps hover throttle, so neither applies.
  const mistakes: MistakeDef[] = [
    { id: 'late-release', name: '', phase: 'rotate', hint: '', demo: { releaseDeg: deg + 15 } },
    ...(punch ? [
      { id: 'throttle-held', name: '', phase: 'rotate' as const, hint: '', demo: { flipThrottle: 0.6 }, fails: false },
      { id: 'late-brake', name: '', phase: 'recover' as const, hint: '', demo: { brakeDelayMs: 400 }, fails: false },
    ] : []),
  ];
  return {
    id, name, description: '', axis, direction,
    rotationDeg: deg,
    doneDeg: deg - 10,
    startRateDps: 100,
    start: { altitude: 10, pitchDeg: 0, speed: 3 }, // in forward flight (Tricktionary #3–#8)
    phases: PHASE_IDS.map((p) => ({ id: p, name: '', goal: '', throttle: '', stick: '' })),
    ghostStepDeg: 45,
    recovery: DEFAULT_RECOVERY,
    thresholds: { ...BACKFLIP.thresholds, maxLossM: o.maxLossM ?? BACKFLIP.thresholds.maxLossM, releaseLateDeg: deg - 10, timeoutMs: 6000 + (deg / 360) * 1500 },
    demo: { hoverMs: 1000, punchThrottle: 0.6, punchMs: punch ? 200 : 0, flipThrottle: 0.12, releaseDeg: deg - 20, holdHover: !punch },
    mistakes,
  };
}

export const ROLL = rotationTrick('roll', 'Roll', 'roll', 1, 360);
export const DOUBLE_ROLL = rotationTrick('double-roll', 'Double Roll', 'roll', 1, 720, { maxLossM: 5 });
export const FRONTFLIP = rotationTrick('frontflip', 'Frontflip', 'pitch', 1, 360);
export const DOUBLE_BACKFLIP = rotationTrick('double-backflip', 'Double Backflip', 'pitch', -1, 720, { maxLossM: 5 });
export const HALF_YAW = rotationTrick('half-yaw', 'Half Yaw', 'yaw', 1, 180, { punch: false });
export const YAW_SPIN = rotationTrick('yaw-spin', 'Yaw Spin', 'yaw', 1, 360, { punch: false });
