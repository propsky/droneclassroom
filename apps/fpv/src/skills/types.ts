import type { FlightModel } from '../physics/flight-model';
import type { DroneSpec } from '../config/drone';
import type { FcSettings } from '../fc/command';
import type { RateAxis } from '../fc/rates';
import type { DemoRun } from '../maneuvers/demo';
import type { Arena, ArenaId } from '../physics/arena';
import type { DroneState } from '../physics/state';
import type { FlightSample } from '../sim/sample';
import type { Check, DrillSide, Mark } from '../drills/types';

/**
 * The skill contract (docs/architecture.md §2). Every flyable skill — Level 1 drills, Backflip and
 * the later levels — implements it; training, records and panels depend only on these types.
 */

export type Level = 1 | 2 | 3 | 4 | 5;
export type SkillKind = 'path' | 'rotation' | 'mixed';
export type Side = DrillSide;
export type SkillMode = 'demo' | 'segment' | 'practice';
/** How well the simulation can teach it (spec 模擬適用度). */
export type Suitability = 'full' | 'partial' | 'physics-dependent';

export interface MistakeInfo {
  id: string;
  name: string; // translated
  /** False when the mistake is real but stays within the pass thresholds (it shows in the values, not the verdict). */
  fails: boolean;
  phase: string | null; // where it happens (a skill with phases shows the hint on that phase)
  hint: string; // what the sticks do wrong (translated)
}

/** What a run is configured with. */
export interface SkillContext {
  drone: DroneSpec;
  arena: Arena;
  fc: FcSettings;
  side: Side;
  startAltitude?: number; // maneuvers: the start height option
  punchThrottle?: number; // maneuvers: the demo's punch option
  /** CREAFLY：示範駕駛飛的飛行模型（沒給＝原作模型）。示範是閉迴路，換模型會照新手感重飛 */
  flight?: FlightModel;
}

export interface StartSpec {
  state: DroneState;
  held: boolean; // held mid-air until the throttle reaches `releaseThrottle` (practice)
  releaseThrottle: number;
}

/** A remark beside the checks, e.g. where the height went. Translated. */
export interface Insight {
  id: string;
  text: string;
}

/** One result format for every skill. */
export interface SkillResult {
  done: boolean;
  success: boolean;
  phase: string | null; // current phase id, for skills with phases
  checks: Check[]; // every measured value with its target
  flags: string[]; // language-neutral ids, translated for display
  insights: Insight[];
  step: string | null; // what to do now (translated), while not done
}

/** One configured run of a skill. */
export interface SkillRun {
  start: StartSpec;
  /** Samples from release on; same samples → same result. */
  judge(samples: readonly FlightSample[]): SkillResult;
  /** The scripted pilot's run (correct, or with a mistake). Starts released at its `start`. */
  demo(mistake: string | null): DemoRun;
}

// Optional capabilities (interface segregation): a run implements only what it has.
export interface HasCourse { marks(): readonly Mark[] }
/** A phase with what to do on the throttle and on the stick axis (`axis`); the UI places both on the hands of the pilot's stick mode. */
export interface PhaseGuideItem { id: string; name: string; goal: string; throttle: string; stick: string; axis: RateAxis }
export interface HasPhases { phases: readonly PhaseGuideItem[] }
export interface HasSegments { segmentStart(phase: string): StartSpec & { demoOffset: number } }
/** Live status sample by sample (phase, Ready/Armed/…, failure), for skills whose phases follow the flight. */
export interface LiveView { status: string; phase: string; finished: boolean; releasedT: number | null; failReason: string | null }
export interface LiveTracker { readonly view: LiveView; feed(s: FlightSample, held: boolean, armed: boolean): LiveView }
export interface HasLiveTracking { track(segment: string | null): LiveTracker }

export const hasCourse = (r: SkillRun): r is SkillRun & HasCourse => 'marks' in r;
export const hasPhases = (r: SkillRun): r is SkillRun & HasPhases => 'phases' in r;
export const hasSegments = (r: SkillRun): r is SkillRun & HasSegments => 'segmentStart' in r;
export const hasLiveTracking = (r: SkillRun): r is SkillRun & HasLiveTracking => 'track' in r;

/** A flyable skill. */
export interface Skill {
  id: string;
  level: Level;
  kind: SkillKind;
  name(): string; // translated
  description(): string; // translated: what to do
  modes: readonly SkillMode[];
  sides: readonly Side[] | null; // null = one way only
  mistakes(): readonly MistakeInfo[];
  suitability: Suitability;
  /** Where it is flown (its references or its room), switched to when picked; absent = any arena. */
  venue?: ArenaId;
  configure(ctx: SkillContext): SkillRun;
}
