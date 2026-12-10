import type { RateAxis } from '../fc/rates';
import type { Level, Side, SkillKind } from '../skills/types';
import type { ArenaId } from '../physics/arena';
import type { OrbitSpec } from './orbit';
import type { OrbitGoal } from './orbit-judge';

/**
 * Level 2–3 tricks built from steps (docs/architecture.md §3): rotate a given angle about an axis,
 * hold an attitude, then level out. The same steps drive the demo pilot; the judgement checks the
 * flown rotations, the exit and the height budget. All numbers are [GUESS] until real flights.
 */

/** Throttle for a step: a stick value, hover, or holding the height the step started at. */
export type StepThrottle = number | 'hover' | 'altitude' | { up: number; down: number }; // up/down: by attitude, as a pilot flies a loop

export type Step =
  | { kind: 'rotate'; axis: RateAxis; dir: 1 | -1; deg: number; throttle: StepThrottle; stick?: number; also?: Partial<Record<RateAxis, number>>; leadDeg?: number } // stick (default full) until turned; `also`: other sticks held meanwhile; leadDeg: let go this early (default: by the rate)
  | { kind: 'hold'; ms?: number; until?: 'slow' | 'apex'; roll?: number; pitch?: number; throttle: StepThrottle } // keep (or reach) an attitude; until slow (horizontal) or the top of a climb
  | { kind: 'level' } // recover: level pitch and roll, brake the fall, settle
  | ({ kind: 'orbit'; laps: number } & OrbitSpec); // circle a tree, thrust tilted towards it (dir mirrored for 'left')

/** What the flight must show. Rotations are pilot-sign degrees (side 'left' mirrors roll and yaw). */
export interface TrickGoal {
  rotations: Partial<Record<RateAxis, number>>; // required rotation about each axis
  exitHeading?: 'same' | 'reversed'; // nose heading at the exit vs the entry
  minAltitude?: number; // lowest allowed height above the ground, m
  maxHeight?: number; // highest allowed height above the ground (stay low: butter knife), m
  maxLoss?: number; // allowed height loss from the start, m
  minGain?: number; // required height gain at the highest point (climbing tricks), m
  minDrop?: number; // required height loss (a dive must dive), m
  backSpeed?: number; // rewind: speed reached back along the entry line, m/s
  maxLateral?: number; // allowed sideways distance from the entry line, m
  inverted?: { ms: number; minTilt?: number }; // must stay inverted (tilt ≥ minTilt, default 165°) at least this long
  noseUpFall?: { ms: number }; // reverse dive: nose up (≥ 45°) while falling (> 2 m/s) at least this long
  maxDrift?: number; // allowed horizontal distance from the start (tricks in place), m
  stall?: { maxSpeed: number; ms?: number }; // horizontal speed must drop below this (flare); with ms: the whole speed, for that long (hanging at the top)
  stopWithin?: number; // flare: horizontal distance from the start of the flare to the stop, m
  bankHold?: { deg: number; ms: number }; // knife edge: bank held at least this long
  swings?: number; // tic-toc: pitch direction changes
  orbit?: OrbitGoal; // trippy spin: laps round a tree, facing out and tilted
}

export interface TrickDef {
  id: string;
  name: string; // FPV name (English)
  level: Level;
  kind: SkillKind;
  sides: readonly Side[] | null; // mirrored roll/yaw for 'left'
  start: { altitude: number; speed: number; sideSpeed?: number; orbit?: OrbitSpec }; // orbit: start mid-orbit round that tree instead // held mid-air, moving forward at `speed` (negative: backward) and right at `sideSpeed` (mirrored for left) when released
  venue?: ArenaId; // where it fits (the gym is 15 m high and 43 m wide)
  steps: readonly Step[];
  goal: TrickGoal;
  timeoutMs: number;
  /** Mistake versions: the same steps with some changed (and whether the result fails). */
  mistakes: readonly { id: string; steps: readonly Step[]; fails: boolean }[];
}
