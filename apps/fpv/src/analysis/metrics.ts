import { t } from '../i18n/i18n';
import { pilotRates, RATE_AXES, type RateAxis } from '../fc/rates';
import { tiltDeg } from '../math/quat';
import { DEG, length } from '../math/vec3';
import type { FlightSample } from '../sim/sample';

/** Recovery = all conditions held together for holdMs (spec 改出條件). [GUESS] values from the spec. */
export interface RecoveryRule {
  tiltDeg: number;
  rateDps: number;
  vSpeed: number;
  holdMs: number;
}
export const DEFAULT_RECOVERY: RecoveryRule = { tiltDeg: 10, rateDps: 30, vSpeed: 0.3, holdMs: 500 };

export interface MetricOptions {
  axis?: RateAxis; // the rotation axis (default pitch)
  direction?: 1 | -1; // stick sign of the rotation in pilot convention (backflip = −1); auto-detected if omitted
  startRateDps: number; // rotation starts when the rate about the axis passes this [GUESS 100]
  doneDeg: number; // rotation counts as complete here [GUESS 350]
  radius: number; // collision radius, m
  ceilingAt: (x: number, z: number) => number | null; // ceiling above a point; null = open sky
  recovery: RecoveryRule;
}

export interface Metrics {
  direction: 1 | -1 | null;
  rotationStartT: number | null;
  rotationDoneT: number | null;
  rotationTimeMs: number | null;
  totalRotationDeg: number; // rotation about the axis over the window, + = the trick's direction
  reverseRotationDeg: number; // furthest rotation the wrong way
  releaseAngleDeg: number | null; // rotation when the axis stick came back to centre
  offAxisDeg: Record<RateAxis, number>; // largest stray rotation about each other axis (the trick's own axis: 0)
  startAlt: number;
  endAlt: number;
  maxAlt: number;
  minAlt: number;
  maxLoss: number;
  endDiff: number;
  groundClearance: number;
  ceilingClearance: number | null;
  recoveredT: number | null;
  recoveryTimeMs: number | null;
  wobbleDeg: number | null; // largest tilt after first coming back near level (instability)
}

const RELEASED = 0.2; // axis stick back under 20% in the trick's direction = released [GUESS]
const NEAR_LEVEL = 15; // deg, start of the wobble window

export function computeMetrics(samples: readonly FlightSample[], o: MetricOptions): Metrics {
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (!first || !last) throw new Error(t('analysis.noSamplesMetrics'));
  const axis = o.axis ?? 'pitch';
  const axisRate = (s: FlightSample) => pilotRates(s.state.omega)[axis];
  const p0 = first.rotation[axis];
  const start = samples.find((s) => (o.direction ? o.direction * axisRate(s) : Math.abs(axisRate(s))) > o.startRateDps);
  const dir = o.direction ?? (start ? (Math.sign(axisRate(start)) as 1 | -1) : null);
  const turned = (s: FlightSample) => (dir ?? 1) * (s.rotation[axis] - p0);
  const startIdx = start ? samples.indexOf(start) : -1;
  const after = startIdx >= 0 ? samples.slice(startIdx) : [];
  const done = after.find((s) => turned(s) >= o.doneDeg) ?? null;
  const releaseIdx = dir ? after.findIndex((s) => dir * s.input[axis] < RELEASED) : -1;
  const doneIdx = done ? samples.indexOf(done) : samples.length;
  const active = after.slice(0, Math.max(0, doneIdx - startIdx + 1));
  const offAxis: Record<RateAxis, number> = { roll: 0, pitch: 0, yaw: 0 };
  for (const s of active) {
    for (const k of RATE_AXES) if (k !== axis) offAxis[k] = Math.max(offAxis[k], Math.abs(s.rotation[k] - start!.rotation[k]));
  }
  const alts = samples.map((s) => s.state.pos.y);
  const maxAlt = Math.max(...alts);
  const minAlt = Math.min(...alts);
  const recovered = done ? recoveredAt(samples.slice(doneIdx), o.recovery) : null;
  return {
    direction: dir,
    rotationStartT: start?.t ?? null,
    rotationDoneT: done?.t ?? null,
    rotationTimeMs: start && done ? done.t - start.t : null,
    totalRotationDeg: turned(last),
    reverseRotationDeg: Math.max(0, ...samples.map((s) => -turned(s))),
    // The stick moved somewhere between the previous sample and this one: take the midpoint.
    releaseAngleDeg: releaseIdx < 0 ? null : releaseIdx === 0 ? turned(after[0]!) : (turned(after[releaseIdx]!) + turned(after[releaseIdx - 1]!)) / 2,
    offAxisDeg: offAxis,
    startAlt: first.state.pos.y,
    endAlt: last.state.pos.y,
    maxAlt,
    minAlt,
    maxLoss: first.state.pos.y - minAlt,
    endDiff: last.state.pos.y - first.state.pos.y,
    groundClearance: minAlt - o.radius,
    ceilingClearance: ceilingClearance(samples, o),
    recoveredT: recovered,
    recoveryTimeMs: recovered !== null && done ? recovered - done.t : null,
    wobbleDeg: done ? wobble(samples.slice(doneIdx), recovered) : null,
  };
}

export function isStable(s: FlightSample, r: RecoveryRule): boolean {
  return tiltDeg(s.state.q) < r.tiltDeg && length(s.state.omega) / DEG < r.rateDps && Math.abs(s.state.vel.y) < r.vSpeed;
}

/** Time at which the recovery conditions have held for `holdMs`, or null. */
export function recoveredAt(samples: readonly FlightSample[], r: RecoveryRule): number | null {
  let since: number | null = null;
  for (const s of samples) {
    if (!isStable(s, r) || s.state.crashed) since = null;
    else if (since === null) since = s.t;
    else if (s.t - since >= r.holdMs) return s.t;
  }
  return null;
}

function wobble(samples: readonly FlightSample[], until: number | null): number | null {
  const near = samples.findIndex((s) => tiltDeg(s.state.q) < NEAR_LEVEL);
  if (near < 0) return null;
  let worst = 0;
  for (const s of samples.slice(near)) {
    if (until !== null && s.t > until) break;
    worst = Math.max(worst, tiltDeg(s.state.q));
  }
  return worst;
}

/** Smallest gap to the ceiling along the path (the roof may curve, so not just at the highest point). */
function ceilingClearance(samples: readonly FlightSample[], o: MetricOptions): number | null {
  let least: number | null = null;
  for (const s of samples) {
    const roof = o.ceilingAt(s.state.pos.x, s.state.pos.z);
    if (roof === null) return null;
    least = Math.min(least ?? Infinity, roof - s.state.pos.y - o.radius);
  }
  return least;
}
