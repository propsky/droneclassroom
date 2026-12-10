import type { Vec3 } from '../math/vec3';

/** Level 1 drills (spec 第一級：基本功). */
export type DrillId = 'hover' | 'altitude' | 'line' | 'speed' | 'sideways' | 'reverse' | 'turns' | 'circle' | 'landing' | 'orbit';
/** Variant: which way the drill is flown (left/right), or the figure 8 (circle drill only). */
export type DrillSide = 'left' | 'right' | 'eight';

/**
 * Drill geometry is in pad-local metres: x right, y up, z back (forward = −z) from the arena's
 * take-off point. Heading: 0 = forward, positive = turned right, degrees.
 */
export interface DrillStart {
  pos: Vec3; // held here (mid-air) until released at hover throttle
  headingDeg: number;
}

/** Course markings, drawn in both views. */
export type Mark =
  | { kind: 'disc'; at: Vec3; radius: number } // target on the ground
  | { kind: 'line'; from: Vec3; to: Vec3 } // line on the ground
  | { kind: 'band'; at: Vec3; radius: number; low: number; high: number } // height band (see-through cylinder)
  | { kind: 'gate'; at: Vec3; dirDeg: number; width: number; low: number; high: number } // fly through along dirDeg
  | { kind: 'ring'; center: Vec3; radius: number; height: number }; // circle path, flown at `height` (drawn on the ground)

/** One flown moment in pad-local terms. */
export interface Point {
  t: number; // ms
  pos: Vec3;
  vel: Vec3;
  headingDeg: number;
  tiltDeg: number;
  landed: boolean;
  crashed: boolean;
}

/** One measured value against its target (spec: 指標旁一律顯示目標值與差距). */
export interface Check {
  id: string; // label: drill.check.<id>
  value: number;
  unit: string;
  target: string; // shown as is, e.g. "< 1 m"
  ok: boolean;
  /** Which part of the move it scores (spec §14.6: entry, execution and exit are scored separately). */
  group?: CheckGroup;
  /** A yes/no check (e.g. a settled exit): shown as ✓ or ✗ only, without value or target. */
  binary?: boolean;
}

export type CheckGroup = 'entry' | 'execution' | 'exit';
export const CHECK_GROUPS: readonly CheckGroup[] = ['entry', 'execution', 'exit'];

export interface DrillResult {
  done: boolean; // the attempt is over (finished, timed out or crashed)
  success: boolean;
  checks: Check[];
  step: string | null; // what to do now (translated), while not done
}

export interface DrillDef {
  id: DrillId;
  sides: readonly DrillSide[] | null; // null = one way only
  timeoutMs: number;
  start(side: DrillSide): DrillStart;
  marks(side: DrillSide): Mark[];
  /** Points from release on; same points → same result. */
  evaluate(track: readonly Point[], side: DrillSide): DrillResult;
}
