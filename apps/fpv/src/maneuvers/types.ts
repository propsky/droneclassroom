import type { RateAxis } from '../fc/rates';
import type { RecoveryRule } from '../analysis/metrics';

export type PhaseId = 'prep' | 'entry' | 'rotate' | 'recover';
export const PHASE_IDS: readonly PhaseId[] = ['prep', 'entry', 'rotate', 'recover'];

/** Spec 招式狀態. */
export type ManeuverStatus = 'Ready' | 'Armed' | 'Flying' | 'Maneuver Active' | 'Recovering' | 'Completed' | 'Failed' | 'Reset';

export interface PhaseDef {
  id: PhaseId;
  name: string;
  goal: string;
  throttle: string; // throttle hint
  stick: string; // hint for the stick axes (the maneuver's axis); the UI places both by the stick mode
}

export interface ManeuverStart {
  altitude: number; // m above the floor
  pitchDeg: number; // initial attitude (0 = level)
  speed: number; // m/s forward (−Z)
}

/** Evaluation thresholds; all [GUESS] until checked against real flights. */
export interface Thresholds {
  maxLossM: number; // 掉高過大
  offAxisDeg: number; // 偏軸過大
  recoveryMs: number; // 改出逾時
  wobbleDeg: number; // 不穩定
  releaseLateDeg: number; // 放桿過晚
  wrongWayDeg: number; // 方向錯誤
  timeoutMs: number; // attempt ends unfinished this long after the entry
  releaseThrottleTol: number; // hold the craft until throttle is within ± this of the hover stick
}

/** Closed-loop demo pilot parameters (the demo input is generated from these, deterministically). */
export interface DemoParams {
  hoverMs: number;
  punchThrottle: number; // 起跳推力 (stick 0..1)
  punchMs: number;
  flipThrottle: number; // throttle while inverted
  releaseDeg: number; // centre the pitch stick here; the rate lag carries the rest
  brakeDelayMs?: number; // after upright, wait this long before braking (a mistake; default 0)
  holdHover?: boolean; // keep hover throttle while rotating instead of `flipThrottle` (yaw spins)
}

/**
 * A common mistake, flown by the same scripted pilot with some demo parameters changed. Shown in
 * demo mode as the main run, with the correct demo alongside for comparison.
 */
export interface MistakeDef {
  id: string;
  name: string;
  phase: PhaseId; // where it happens (its card gets the hint)
  hint: string; // what the sticks do wrong
  demo: Partial<DemoParams>;
  /** False when the mistake stays within the pass thresholds (visible in the values, not the verdict). */
  fails?: boolean;
}

export interface ManeuverDef {
  id: string;
  name: string;
  description: string;
  axis: RateAxis; // the axis it rotates about
  direction: 1 | -1; // pilot stick sign on that axis (backflip: pitch back = −1; roll right = +1)
  rotationDeg: number;
  doneDeg: number; // rotation counted complete
  startRateDps: number; // rotation-time start
  start: ManeuverStart;
  phases: PhaseDef[];
  ghostStepDeg: number;
  recovery: RecoveryRule;
  thresholds: Thresholds;
  demo: DemoParams;
  mistakes?: readonly MistakeDef[]; // demo-only wrong versions
}
