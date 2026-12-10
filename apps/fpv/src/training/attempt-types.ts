import type { LossReport } from '../analysis/altitude-loss';
import type { Metrics } from '../analysis/metrics';
import type { DroneSpec } from '../config/drone';
import type { FcSettings } from '../fc/command';
import type { DemoRun } from '../maneuvers/demo';
import type { Arena } from '../physics/arena';
import type { Recording } from '../record/recording';
import type { Side, SkillResult } from '../skills/types';

export type TrainingMode = 'demo' | 'segment' | 'practice';

/** Which skill an attempt flew and how it was configured (enough to judge it again). */
export interface AttemptSkill {
  id: string;
  side: Side;
  startAltitude?: number; // maneuver option
  punchThrottle?: number; // maneuver demo option
}

/** What the session hands over when an attempt ends (or an import provides). */
export interface AttemptInput {
  skill: AttemptSkill | null; // null = free flight
  mode: TrainingMode | null; // null = free flight
  segment: string | null; // segment practice: the phase it started from
  mistake: string | null; // a mistake demo
  recording: Recording;
  releasedT: number; // sim time the craft was released (attempt start)
  demoOffset: number | null; // demo time = sample time − releasedT + demoOffset
  demo: DemoRun | null; // the correct demo (stick overlay); imported attempts carry its sticks only
  drone: DroneSpec;
  arena: Arena;
  fc?: FcSettings; // the flight settings it was flown with (judging needs the hover throttle); default: the log's current ones
}

/** One recorded attempt: what the history, replay, progress and trajectory files read. */
export interface Attempt extends AttemptInput {
  id: number;
  label: string;
  result: SkillResult | null; // the skill's judgement, recomputed from the recording; null for free flight
  metrics: Metrics; // free flight: auto-detected flip
  loss: LossReport; // where the height went (timeline bands)
  imported: boolean; // loaded from a file: shown as such, never counts toward progress
}
