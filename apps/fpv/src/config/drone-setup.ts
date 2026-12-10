import { t } from '../i18n/i18n';
import { DEFAULT_DRONE, GRAVITY, maxThrustN, type DroneSpec } from './drone';

/**
 * The airframe as a pilot describes it — weight, thrust-to-weight, hover throttle, top speed — turned
 * into the physics (and back). A 4AX has no lift: thrust ∝ throttle^n with n from the hover point;
 * drag from the top speed (full throttle, tilted just enough to hold height). The default 5" craft
 * converts back to exactly DEFAULT_DRONE, so tricks tuned on it are unchanged.
 */
export interface DroneSetup {
  massG: number; // all-up weight
  thrustToWeight: number; // total max thrust ÷ weight
  hoverPercent: number; // throttle that holds a level hover
  topSpeedKmh: number; // full throttle, level flight
}

/** Thrust available sideways at full throttle while holding height, N. */
const sideThrust = (d: DroneSpec) => Math.sqrt(Math.max(0, maxThrustN(d) ** 2 - (d.massKg * GRAVITY) ** 2));

/** Speed where drag equals the sideways thrust (linear + quadratic drag), m/s. */
export function topSpeedMs(d: DroneSpec): number {
  const f = sideThrust(d);
  if (d.dragCoeff === 0) return f / d.linearDrag;
  return (-d.linearDrag + Math.sqrt(d.linearDrag ** 2 + 4 * d.dragCoeff * f)) / (2 * d.dragCoeff);
}

export function setupOf(d: DroneSpec): DroneSetup {
  const weight = d.massKg * GRAVITY;
  return {
    massG: d.massKg * 1000,
    thrustToWeight: maxThrustN(d) / weight,
    hoverPercent: (weight / maxThrustN(d)) ** (1 / d.thrustExponent) * 100,
    topSpeedKmh: topSpeedMs(d) * 3.6,
  };
}

const LIMITS = { massG: [10, 3000], thrustToWeight: [1.5, 20], hoverPercent: [5, 90], topSpeedKmh: [10, 300] } as const;

/** The physics for `s` on top of `base` (size, camera, response); a reason in words when it cannot fly. */
export function droneFromSetup(s: DroneSetup, base: DroneSpec = DEFAULT_DRONE): DroneSpec | string {
  for (const [k, [lo, hi]] of Object.entries(LIMITS) as [keyof DroneSetup, readonly [number, number]][]) {
    if (!(s[k] >= lo && s[k] <= hi)) return t('drone.range', { name: t(`drone.${k}`), lo, hi });
  }
  const massKg = s.massG / 1000;
  const n = Math.log(1 / s.thrustToWeight) / Math.log(s.hoverPercent / 100);
  if (!(n >= 0.8 && n <= 3.5)) return t('drone.hoverMismatch', { lo: (100 * (1 / s.thrustToWeight) ** (1 / 0.8)).toFixed(0), hi: (100 * (1 / s.thrustToWeight) ** (1 / 3.5)).toFixed(0) });
  const linearDrag = base.linearDrag * (massKg / base.massKg); // rotor drag grows with the craft
  const d: DroneSpec = { ...base, massKg, motorThrustKgf: (s.thrustToWeight * massKg) / base.motorCount, thrustExponent: n, linearDrag, dragCoeff: 0 };
  const v = s.topSpeedKmh / 3.6;
  const dragCoeff = (sideThrust(d) - linearDrag * v) / v ** 2;
  if (dragCoeff < 0) return t('drone.tooSlow', { max: ((sideThrust(d) / linearDrag) * 3.6).toFixed(0) });
  return { ...d, dragCoeff };
}
