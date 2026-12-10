import { t } from '../i18n/i18n';
import { isStable } from '../analysis/metrics';
import { pilotRates } from '../fc/rates';
import type { FlightSample } from '../sim/sample';
import type { ManeuverDef, ManeuverStatus, PhaseId } from './types';

export interface TrackerView {
  status: ManeuverStatus;
  phase: PhaseId;
  turned: number; // deg into the flip since release (+ = right direction)
  releasedT: number | null;
  phaseStart: Partial<Record<PhaseId, number>>; // sim time each phase began
  failReason: string | null;
  finished: boolean; // Completed or Failed
}

const PUNCH_ABOVE_HOVER = 0.1; // throttle this far over hover = the jump has started

/** Follows one attempt sample by sample and decides the phase and status (spec 四個階段). */
export class ManeuverTracker {
  private v: TrackerView = { status: 'Ready', phase: 'prep', turned: 0, releasedT: null, phaseStart: {}, failReason: null, finished: false };
  private rot0 = 0;
  private stableSince: number | null = null;

  /** `from` starts mid-maneuver (segment practice): the phase and rotation already reached. */
  constructor(
    private readonly def: ManeuverDef,
    private readonly hover: number,
    private readonly from: { phase: PhaseId; turned: number } = { phase: 'prep', turned: 0 },
  ) {
    this.v = { ...this.v, phase: from.phase };
  }

  get view(): TrackerView {
    return this.v;
  }

  feed(s: FlightSample, held: boolean, armed: boolean): TrackerView {
    if (this.v.finished) return this.v;
    if (held) {
      this.v = { ...this.v, status: armed ? 'Armed' : 'Ready' };
      return this.v;
    }
    if (this.v.releasedT === null) {
      this.rot0 = s.rotation[this.def.axis] - this.def.direction * this.from.turned;
      const status: ManeuverStatus = this.from.phase === 'prep' ? 'Flying' : this.from.phase === 'recover' ? 'Recovering' : 'Maneuver Active';
      this.v = { ...this.v, status, releasedT: s.t, phaseStart: { [this.from.phase]: s.t } };
    }
    const d = this.def;
    const turned = d.direction * (s.rotation[d.axis] - this.rot0);
    const rate = d.direction * pilotRates(s.state.omega)[d.axis];
    let { phase, status } = this.v;
    const phaseStart = { ...this.v.phaseStart };
    const enter = (p: PhaseId) => {
      phase = p;
      phaseStart[p] = s.t;
    };
    if (phase === 'prep' && (s.input.throttle > this.hover + PUNCH_ABOVE_HOVER || d.direction * s.input[d.axis] > 0.3 || rate > d.startRateDps)) {
      enter('entry');
      status = 'Maneuver Active';
    }
    if (phase === 'entry' && turned >= 90) enter('rotate');
    if (phase === 'rotate' && turned >= d.doneDeg) {
      enter('recover');
      status = 'Recovering';
    }
    let failReason: string | null = null;
    let finished = false;
    if (phase === 'recover') {
      if (!isStable(s, d.recovery)) this.stableSince = null;
      else if (this.stableSince === null) this.stableSince = s.t;
      else if (s.t - this.stableSince >= d.recovery.holdMs) {
        status = 'Completed';
        finished = true;
      }
    }
    if (s.state.crashed) failReason = t('fail.crash', { reason: s.state.crashReason ?? '' });
    else if (-turned > d.thresholds.wrongWayDeg) failReason = t('fail.wrongWay');
    else if (!finished && phaseStart.entry !== undefined && s.t - phaseStart.entry > d.thresholds.timeoutMs) failReason = t('fail.timeout');
    if (failReason) {
      status = 'Failed';
      finished = true;
    }
    this.v = { status, phase, turned, releasedT: this.v.releasedT, phaseStart, failReason, finished };
    return this.v;
  }
}
