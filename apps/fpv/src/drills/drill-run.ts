import { fromAxisAngle } from '../math/quat';
import { add, DEG, vec3, type Vec3 } from '../math/vec3';
import { airborneAt, type DroneState } from '../physics/state';
import type { FlightSample } from '../sim/sample';
import { toPoint } from './geometry';
import type { DrillDef, DrillResult, DrillSide, Mark, Point } from './types';

/**
 * One drill flown from one arena's take-off point: the held start state, the course marks,
 * and the evaluation of the recorded samples (cached while the recording only grows).
 */
export class DrillRun {
  private cache: { first: FlightSample | undefined; n: number; result: DrillResult } | null = null;

  constructor(readonly def: DrillDef, readonly side: DrillSide, readonly origin: Vec3) {}

  startState(): DroneState {
    const s = this.def.start(this.side);
    return airborneAt(add(this.origin, s.pos), fromAxisAngle(vec3(0, 1, 0), -s.headingDeg * DEG));
  }

  private courseMarks: Mark[] | null = null;

  /** The course marks (the same array every call, so the view rebuilds only for a new course). */
  marks(): Mark[] {
    return (this.courseMarks ??= this.def.marks(this.side));
  }

  /** Evaluate the samples from release on. Points are converted once, as the recording grows. */
  evaluate(samples: readonly FlightSample[]): DrillResult {
    if (!samples.length) return { done: false, success: false, checks: [], step: null }; // not released yet
    const c = this.cache;
    if (c && c.first === samples[0] && c.n === samples.length) return c.result;
    if (!c || c.first !== samples[0] || samples.length < this.points.length) this.points = [];
    for (let i = this.points.length; i < samples.length; i++) this.points.push(toPoint(samples[i]!, this.origin));
    const result = this.def.evaluate(this.points, this.side);
    this.cache = { first: samples[0], n: samples.length, result };
    return result;
  }

  private points: Point[] = [];
}
