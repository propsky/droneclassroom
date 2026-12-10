import type { FcSettings } from '../fc/command';
import type { ControlFrame } from '../input/types';
import { demoFrameAt } from '../maneuvers/demo';
import { indexAt, Recorder } from '../record/recording';
import type { LiveView, MistakeInfo, Side, Skill, SkillResult, SkillRun } from '../skills/types';
import { FlightSim } from '../sim/flight-sim';
import { InputTimeline, NEUTRAL } from '../sim/input-timeline';
import type { FlightSample } from '../sim/sample';
import { AttemptLog, type Attempt } from './attempt-log';
import { FIELD_COURSE, withGates } from '../race/course';
import { RaceTracker, type RaceView } from '../race/race';
import { batteryFor, flightFor, raceOn, trainingRun, type SessionConfig, type TrainingRun, windFor } from './training-run';

export type { SessionConfig } from './training-run';

const KEEP_INPUT_MS = 5000;
const TAIL_MS = 600; // keep recording briefly after the attempt ends
const RELEASE_TOL = 0.05; // a held craft is released at its release throttle ±5% (spec)

/**
 * Simulation + recording + cutting attempts, for whatever the training run says is being flown.
 * It knows no skill: starts, scripts, live tracking and judging all come from the run. No DOM.
 */
export class Session {
  private sim: FlightSim;
  private timeline = new InputTimeline();
  private recorder = new Recorder();
  private tr!: TrainingRun;
  private releasedT: number | null = null;
  private endT: number | null = null;
  private finished = false;
  private current: FlightSample;
  private lastArmed = false; // a scripted demo counts as armed
  private target = 0; // sim time we owe; keeps sub-step remainders so sim speed matches real time
  private raceTracker: RaceTracker | null = null; // CREAFLY：穿門計時
  readonly log = new AttemptLog();
  /** Result of the attempt finished since the last reset (spec: reset clears the metrics). */
  result: Attempt | null = null;
  /**
   * Told when a recording reached MAX_RECORD_MS: free flight goes on in a new attempt (`continued`),
   * a skill attempt just ends there.
   */
  onRecordingFull: ((continued: boolean) => void) | null = null;

  constructor(private cfg: SessionConfig) {
    this.sim = new FlightSim(cfg, (s) => this.onSample(s));
    this.current = this.sim.latest;
    this.reset();
  }

  get config(): SessionConfig { return this.cfg; }
  /** CREAFLY：穿門計時（沒開賽道＝null）。 */
  get race(): RaceView | null { return this.raceTracker?.view ?? null; }
  get latest(): FlightSample { return this.current; }
  get held(): boolean { return this.sim.held; }
  get recording(): readonly FlightSample[] { return this.recorder.view(); }
  get skill(): Skill | null { return this.tr.skill; }
  get skillRun(): SkillRun | null { return this.tr.run; }
  get mode(): SessionConfig['mode'] { return this.tr.mode; }
  get side(): Side { return this.tr.side; }
  /** Live status of skills followed sample by sample (phases, Ready/Armed/…), else null. */
  get trackerView(): LiveView | null { return this.tr.tracker?.view ?? null; }
  /** Throttle stick that releases a held craft (hover, or the demo's throttle at a segment start). */
  get releaseAt(): number { return this.tr.start.releaseThrottle; }
  /** The mistake being demonstrated (demo mode only). */
  get mistake(): MistakeInfo | null { return this.tr.mistake; }
  /** A demo whose attempt is over: nothing more to show, so the simulation stops until a reset (R). */
  get demoOver(): boolean { return this.finished && this.tr.script !== null; }

  /** The skill's judgement of the attempt so far (null for free flight or before release). */
  liveResult(): SkillResult | null {
    return this.tr.run && this.releasedT !== null ? this.tr.run.judge(this.recorder.view()) : null;
  }

  /** Time in the correct demo matching sample time t (a demo is released at 0, even before ▶). */
  private demoTime(t: number): number | null {
    const released = this.releasedT ?? (this.tr.script ? 0 : null);
    return this.tr.reference && released !== null ? t - released + this.tr.demoOffset : null;
  }

  /** While a mistake plays: the correct demo's path up to sample time t, for comparison. */
  reference(t: number): readonly FlightSample[] | null {
    const at = this.demoTime(t);
    const ref = this.tr.reference;
    return this.tr.mistake && ref && at !== null ? ref.samples.slice(0, indexAt(ref.samples, at) + 1) : null;
  }

  /** The correct demo's stick input matching sample time t (stick overlay), or null. */
  demoFrame(t: number): ControlFrame | null {
    const at = this.demoTime(t);
    return this.tr.reference && at !== null ? demoFrameAt(this.tr.reference, at) : null;
  }

  configure(change: Partial<SessionConfig>): void { this.cfg = { ...this.cfg, ...change }; this.reset(); }
  /** Demo/segment speed changes at once, without restarting the attempt. */
  setSpeed(speed: number): void { this.cfg = { ...this.cfg, speed }; }

  /** Rates/throttle apply immediately (no reset) for free flight; a skill restarts (its demo depends on them). */
  setFc(fc: FcSettings): void {
    if (this.tr.skill) return this.configure({ fc });
    this.cfg = { ...this.cfg, fc };
    this.log.fc = fc;
    this.sim.setFc(fc);
  }

  /** Spec: reset clears trail, ghosts, metrics and progress; calibration is untouched. */
  reset(): void {
    this.finishAttempt();
    this.result = null;
    const c = this.cfg;
    this.tr = trainingRun(c);
    this.log.fc = c.fc;
    this.timeline = new InputTimeline(this.tr.script?.inputs ?? []);
    this.target = 0;
    this.newRecording();
    const race = raceOn(c);
    this.raceTracker = race ? new RaceTracker(FIELD_COURSE) : null; // 重來＝圈速重算
    this.sim.reset({ ...c, ...(race && { arena: withGates(c.arena, FIELD_COURSE) }), wind: windFor(c), battery: batteryFor(c), flight: flightFor(c) }, this.tr.start.state, this.tr.script?.inputs[0]); // paused before ▶, the sticks already show the demo's first input
    this.sim.held = this.tr.start.held && !this.tr.script;
    this.current = this.sim.latest;
  }

  /**
   * Advance by real elapsed ms. `flight` is the gated stick frame (null = neutral, disarmed);
   * `polled` are the gated frames sampled during this interval, with `t` = real ms into it.
   */
  advance(realDtMs: number, flight: ControlFrame | null, armed: boolean, polled: readonly ControlFrame[] = []): void {
    const scripted = this.tr.script !== null;
    const scale = this.tr.skill && this.tr.mode !== 'practice' ? this.cfg.speed : 1;
    const base = Math.max(this.target, this.sim.now);
    this.lastArmed = scripted || armed;
    if (!scripted) {
      const frame = { ...(flight ?? NEUTRAL), t: 0 }; // t = real ms into this interval
      if (this.sim.held && armed && Math.abs(frame.throttle - this.releaseAt) <= RELEASE_TOL) this.sim.held = false;
      const last = this.timeline.all().at(-1)?.t ?? 0;
      for (const f of polled.length ? polled : [frame]) this.timeline.push({ ...f, t: Math.max(last, base + f.t * scale) });
    }
    this.target = base + realDtMs * scale;
    this.sim.advanceTo(this.target, this.timeline);
    if (!scripted) this.timeline.trimBefore(this.sim.now - KEEP_INPUT_MS);
    // A skill without live tracking ends when its judgement says so.
    if (this.tr.run && !this.tr.tracker && this.releasedT !== null && this.endT === null && this.tr.run.judge(this.recorder.view()).done) this.endT = this.sim.now;
    if (this.endT !== null && this.sim.now - this.endT >= TAIL_MS) {
      this.finishAttempt();
      // Free flight: every takeoff→landing is its own attempt; after a crash wait for reset. A skill waits for reset.
      if (!this.tr.skill && !this.current.state.crashed) this.newRecording();
    }
    // CREAFLY：自由飛行墜毀後翻龜／擺正又能飛了：下一次起飛是新的一筆
    if (!this.tr.skill && this.finished && this.endT !== null && !this.current.state.crashed) this.newRecording();
  }

  private newRecording(): void {
    this.recorder = new Recorder();
    this.releasedT = null;
    this.endT = null;
    this.finished = false;
  }

  private onSample(s: FlightSample): void {
    let phase = 'free';
    const tracker = this.tr?.tracker;
    if (!tracker) {
      if (this.releasedT === null && !s.state.landed && !s.state.crashed && !this.sim.held) this.releasedT = s.t;
      if (this.releasedT !== null && this.endT === null && (s.state.landed || s.state.crashed)) this.endT = s.t;
    } else {
      const v = tracker.feed(s, this.sim.held, this.lastArmed);
      phase = v.finished ? (v.status === 'Completed' ? 'done' : 'failed') : this.sim.held ? 'held' : v.phase;
      if (v.releasedT !== null && this.releasedT === null) this.releasedT = v.releasedT;
      if (v.finished && this.endT === null) this.endT = s.t;
    }
    this.current = { ...s, phase };
    this.raceTracker?.feed(s);
    if (!this.finished && this.releasedT !== null && this.recorder.overflows(s.t)) this.recordingFull(s.t);
    if (!this.finished && this.releasedT !== null) this.recorder.push(this.current);
  }

  /** Full recording: log it; free flight keeps flying into a new attempt from this sample. */
  private recordingFull(t: number): void {
    this.finishAttempt();
    const continued = !this.tr.skill;
    if (continued) {
      this.newRecording();
      this.releasedT = t;
    } else this.finished = true; // a skill attempt cut at the limit still stops recording
    this.onRecordingFull?.(continued);
  }

  private finishAttempt(): void {
    if (this.finished || this.releasedT === null || this.recorder.length < 2) return;
    this.finished = true;
    const { skill, side, mode, script, tracker, run, mistake } = this.tr;
    const recording = this.recorder.recording();
    if (!skill && !recording.samples.some((s) => !s.state.landed)) return;
    const over = tracker ? tracker.view.finished : run ? run.judge(recording.samples).done : true;
    if (script && !over) return; // a demo cut short teaches nothing
    const c = this.cfg;
    this.result = this.log.add({
      skill: skill && { id: skill.id, side, startAltitude: c.startAltitude, punchThrottle: c.punchThrottle ?? undefined },
      mode: skill ? mode : null, segment: mode === 'segment' ? c.segment : null, mistake: mistake?.id ?? null,
      recording, releasedT: this.releasedT, demoOffset: this.tr.reference ? this.tr.demoOffset : null, demo: this.tr.reference,
      drone: c.drone, arena: c.arena, fc: c.fc,
    });
  }
}
