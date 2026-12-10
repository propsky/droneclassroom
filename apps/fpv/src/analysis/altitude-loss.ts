import { t } from '../i18n/i18n';
import { GRAVITY, type DroneSpec } from '../config/drone';
import { rotate, tiltDeg } from '../math/quat';
import { length, vec3 } from '../math/vec3';
import type { FlightSample } from '../sim/sample';

/** Why height was lost, in priority order (each moment gets exactly one kind). */
export type LossKind = 'thrust-down' | 'low-thrust' | 'late-brake' | 'braking';

export const lossLabel = (k: LossKind): string => t(`loss.${k}` as const);

export const NOTABLE_LOSS_M = 0.2; // below this the attempt "did not lose height" and no cause is named [GUESS]
export const LOW_THRUST_FRACTION = 0.5; // vertical thrust below half the weight counts as "low" [GUESS]
const UPRIGHT_DEG = 60;

export interface LossSegment {
  kind: LossKind;
  from: number; // ms
  to: number;
  loss: number; // m of height lost inside the segment (≥ 0)
}

export interface LossReport {
  segments: LossSegment[];
  totals: Record<LossKind, number>;
  main: LossKind | null; // largest contributor, null if no height was lost
  brakeT: number | null; // first time vertical thrust exceeded the weight while falling
  /** Height change split by force: Δh = initial velocity + gravity + thrust + drag (approximate). */
  split: { initialVelocity: number; gravity: number; thrust: number; drag: number; actual: number };
}

const thrustUp = (s: FlightSample) => rotate(s.state.q, vec3(0, s.thrust, 0)).y;

/** Deterministic rule set over a window of samples (spec 掉高原因). */
export function analyzeAltitudeLoss(samples: readonly FlightSample[], drone: DroneSpec): LossReport {
  const weight = drone.massKg * GRAVITY;
  const totals: Record<LossKind, number> = { 'thrust-down': 0, 'low-thrust': 0, 'late-brake': 0, braking: 0 };
  const segments: LossSegment[] = [];
  let brakeT: number | null = null;
  let fell = false;
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (!first || !last) throw new Error(t('analysis.noSamplesLoss'));
  const split = { initialVelocity: first.state.vel.y * ((last.t - first.t) / 1000), gravity: 0, thrust: 0, drag: 0, actual: last.state.pos.y - first.state.pos.y };
  for (let i = 0; i + 1 < samples.length; i++) {
    const a = samples[i]!;
    const b = samples[i + 1]!;
    const dt = (b.t - a.t) / 1000;
    const lever = (last.t - (a.t + b.t) / 2) / 1000; // an impulse now moves the craft for the rest of the window
    const ty = thrustUp(a);
    const v = a.state.vel;
    const dragY = -(drone.linearDrag + drone.dragCoeff * length(v)) * v.y;
    split.gravity += -GRAVITY * dt * lever;
    split.thrust += (ty / drone.massKg) * dt * lever;
    split.drag += (dragY / drone.massKg) * dt * lever;
    if (v.y < -0.3) fell = true;
    if (brakeT === null && fell && ty > weight && v.y < 0) brakeT = a.t;
    const dh = b.state.pos.y - a.state.pos.y;
    if (dh >= 0) continue;
    const kind: LossKind = ty < 0 ? 'thrust-down'
      : ty < LOW_THRUST_FRACTION * weight ? 'low-thrust'
      : brakeT === null && tiltDeg(a.state.q) < UPRIGHT_DEG ? 'late-brake'
      : 'braking';
    totals[kind] -= dh;
    const prev = segments[segments.length - 1];
    if (prev && prev.kind === kind && prev.to === a.t) {
      prev.to = b.t;
      prev.loss -= dh;
    } else segments.push({ kind, from: a.t, to: b.t, loss: -dh });
  }
  const ranked = (Object.keys(totals) as LossKind[]).filter((k) => k !== 'braking' && totals[k] > 0.01).sort((x, y) => totals[y] - totals[x]);
  return { segments, totals, main: ranked[0] ?? null, brakeT, split };
}

/** Names a main cause only when the attempt really ended up below its start height. */
export const withNotableLoss = (r: LossReport, maxLoss: number): LossReport => (maxLoss >= NOTABLE_LOSS_M ? r : { ...r, main: null });
