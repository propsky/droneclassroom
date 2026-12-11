import { demoFlight } from '../skills/realistic';
import type { BatterySpec } from '../physics/battery';
import type { FlightModel } from '../physics/flight-model';
import type { Wind } from '../physics/wind';
import { collisionRadiusM, type DroneSpec } from '../config/drone';
import { hoverStick, type FcSettings } from '../fc/command';
import type { DemoRun } from '../maneuvers/demo';
import type { Arena } from '../physics/arena';
import { restingAt } from '../physics/state';
import { sideOf } from '../skills/catalog';
import { hasLiveTracking, hasSegments, type LiveTracker, type MistakeInfo, type Side, type Skill, type SkillRun, type StartSpec } from '../skills/types';
import type { TrainingMode } from './attempt-types';

/** What the pilot chose; the session builds a training run from it on every reset. */
export interface SessionConfig {
  drone: DroneSpec;
  arena: Arena;
  fc: FcSettings;
  skill: Skill | null; // null = free flight
  mode: TrainingMode;
  side: string | null;
  mistake: string | null; // demo mode: fly this mistake, the correct demo alongside
  segment: string; // segment mode: phase to start from ('prep' = whole maneuver)
  speed: number; // simulation speed in demo/segment modes (the timeline's speed, 0.1–2)
  startAltitude: number; // maneuver option
  punchThrottle: number | null; // maneuver demo option (null = the maneuver's own)
  wind: Wind; // applies on the open field when the pilot flies; demos fly in still air
  battery?: BatterySpec; // CREAFLY：擬真電池（沒有＝關）；示範不用
  flight?: FlightModel; // CREAFLY：擬真飛行物理（沒有＝原作模型）；示範不用
  race?: boolean; // CREAFLY：穿門賽道（只在空曠草地的自由飛行）
}

/**
 * One way of flying (strategy): where it starts, who flies (the pilot, or a scripted demo), what the
 * correct demo is for comparison, and how the flight is followed live. Free flight has no skill.
 */
export interface TrainingRun {
  readonly skill: Skill | null;
  readonly side: Side;
  readonly mode: TrainingMode;
  readonly run: SkillRun | null;
  readonly start: StartSpec;
  readonly script: DemoRun | null; // demo mode: the run that plays (the mistake, or the correct one)
  readonly reference: DemoRun | null; // the correct demo: stick overlay, and the path beside a mistake
  readonly demoOffset: number; // demo time at release (segments start mid-demo)
  readonly mistake: MistakeInfo | null;
  readonly tracker: LiveTracker | null; // skills whose phases follow the flight sample by sample
}

export function trainingRun(c: SessionConfig): TrainingRun {
  const hover = hoverStick(c.fc, c.drone);
  const skill = c.skill;
  if (!skill) {
    const state = restingAt(c.arena.start, collisionRadiusM(c.drone));
    return { skill: null, side: 'right', mode: 'practice', run: null, start: { state, held: false, releaseThrottle: hover }, script: null, reference: null, demoOffset: 0, mistake: null, tracker: null };
  }
  const side = sideOf(skill, c.side);
  const run = skill.configure({ drone: c.drone, arena: c.arena, fc: c.fc, side, startAltitude: c.startAltitude, punchThrottle: c.punchThrottle ?? undefined, flight: demoFlightFor(c) });
  const mode = skill.modes.includes(c.mode) ? c.mode : 'practice';
  const reference = run.demo(null);
  const track = (segment: string | null) => (hasLiveTracking(run) ? run.track(segment) : null);
  const base = { skill, side, mode, run, reference };
  if (mode === 'demo') {
    const mistake = skill.mistakes().find((m) => m.id === c.mistake) ?? null;
    return { ...base, start: { ...run.start, held: false }, script: mistake ? run.demo(mistake.id) : reference, demoOffset: 0, mistake, tracker: track(null) };
  }
  if (mode === 'segment' && hasSegments(run) && c.segment !== 'prep') {
    const s = run.segmentStart(c.segment);
    return { ...base, start: s, script: null, demoOffset: s.demoOffset, mistake: null, tracker: track(c.segment) };
  }
  return { ...base, start: run.start, script: null, demoOffset: 0, mistake: null, tracker: track(null) };
}

/** The wind the simulator uses: only on the open field and never in a demo (a demo shows the clean move). */
/** CREAFLY：擬真電池只在自己飛時有；示範一律是原作的無限電量。 */
export const batteryFor = (c: Pick<SessionConfig, 'battery' | 'mode' | 'skill'>): BatterySpec | undefined =>
  c.battery && !(c.skill && c.mode === 'demo') ? c.battery : undefined;

/** CREAFLY：示範駕駛用的飛行模型（擬真模式下大多也用擬真，例外見 skills/realistic.ts）。 */
export const demoFlightFor = (c: Pick<SessionConfig, 'flight' | 'mode' | 'skill' | 'mistake'>): FlightModel | undefined =>
  c.skill ? demoFlight(c.skill.id, c.mode === 'demo' ? c.mistake : null, c.flight) : undefined;

/** CREAFLY：模擬用的飛行模型：自己飛＝設定的模型；看示範＝示範駕駛飛的那個（才重現得出來）。 */
export const flightFor = (c: Pick<SessionConfig, 'flight' | 'mode' | 'skill' | 'mistake'>): FlightModel | undefined =>
  c.skill && c.mode === 'demo' ? demoFlightFor(c) : c.flight;

/** CREAFLY：穿門賽道只在空曠草地的自由飛行（招式有自己的場地與路線）。 */
export const raceOn = (c: Pick<SessionConfig, 'race' | 'skill' | 'arena'>): boolean => !!c.race && !c.skill && c.arena.id === 'grass';

export const windFor = (c: Pick<SessionConfig, 'wind' | 'arena' | 'mode' | 'skill'>): Wind | undefined =>
  c.arena.id === 'grass' && !(c.skill && c.mode === 'demo') && c.wind.speed > 0 ? c.wind : undefined;

