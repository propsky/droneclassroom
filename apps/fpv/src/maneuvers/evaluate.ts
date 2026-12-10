import { t } from '../i18n/i18n';
import { analyzeAltitudeLoss, withNotableLoss, type LossReport } from '../analysis/altitude-loss';
import { computeMetrics, type Metrics } from '../analysis/metrics';
import { collisionRadiusM, type DroneSpec } from '../config/drone';
import { ceilingAt, type Arena } from '../physics/arena';
import type { FlightSample } from '../sim/sample';
import type { ManeuverDef } from './types';

export type MainStatus = 'incomplete' | 'complete' | 'crashed';
export type Flag = 'wrong-direction' | 'too-much-loss' | 'unstable' | 'off-axis' | 'slow-recovery' | 'late-release';
export const flagText = (f: Flag): string => t(`flag.${f}` as const);

export interface Evaluation {
  status: MainStatus;
  flags: Flag[];
  passed: boolean; // completed with no flags
  metrics: Metrics;
  loss: LossReport;
}

/** Same samples → same result (spec 評估). Samples run from release to the end of the attempt. */
export function evaluate(def: ManeuverDef, samples: readonly FlightSample[], completed: boolean, drone: DroneSpec, arena: Arena): Evaluation {
  const m = computeMetrics(samples, {
    axis: def.axis, direction: def.direction, startRateDps: def.startRateDps, doneDeg: def.doneDeg,
    radius: collisionRadiusM(drone), ceilingAt: (x, z) => ceilingAt(arena, x, z), recovery: def.recovery,
  });
  const th = def.thresholds;
  const crashed = samples.some((s) => s.state.crashed);
  const status: MainStatus = crashed ? 'crashed' : completed ? 'complete' : 'incomplete';
  const flags: Flag[] = [];
  if (m.reverseRotationDeg > th.wrongWayDeg) flags.push('wrong-direction');
  if (m.maxLoss > th.maxLossM) flags.push('too-much-loss');
  if (m.wobbleDeg !== null && m.wobbleDeg > th.wobbleDeg) flags.push('unstable');
  if (Math.max(...Object.values(m.offAxisDeg)) > th.offAxisDeg) flags.push('off-axis');
  if (m.rotationDoneT !== null && (m.recoveryTimeMs === null || m.recoveryTimeMs > th.recoveryMs)) flags.push('slow-recovery');
  if (m.releaseAngleDeg !== null && m.releaseAngleDeg > th.releaseLateDeg) flags.push('late-release');
  const from = m.rotationStartT ?? samples[0]!.t;
  const to = m.recoveredT ?? samples[samples.length - 1]!.t;
  const window = samples.filter((s) => s.t >= from && s.t <= to);
  return { status, flags, passed: status === 'complete' && flags.length === 0, metrics: m, loss: withNotableLoss(analyzeAltitudeLoss(window.length > 1 ? window : samples, drone), m.maxLoss) };
}
