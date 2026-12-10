import { t } from '../i18n/i18n';
import { DEG, type Vec3 } from '../math/vec3';
import type { ControlFrame } from '../input/types';

export const RATE_AXES = ['roll', 'pitch', 'yaw'] as const;
export type RateAxis = (typeof RATE_AXES)[number];
/** Betaflight's five rates types, plus the plain linear profile kept from Phase 2. */
export const RATES_TYPES = ['actual', 'betaflight', 'quick', 'kiss', 'raceflight', 'linear'] as const;
export type RatesType = (typeof RATES_TYPES)[number];

/**
 * Per-axis rate settings in the units Betaflight Configurator shows (PID Tuning → Rateprofile
 * Settings), so a pilot copies the three numbers as they appear. Their meaning depends on the type:
 * actual: Center Sensitivity °/s, Max Rate °/s, Expo · betaflight: RC Rate, Super Rate, RC Expo ·
 * quick: RC Rate, Max Rate °/s, Expo · kiss: RC Rate, Rate, RC Curve · raceflight: Rate °/s, Acro+, Expo (0–100) ·
 * linear: only `rate` (°/s at full stick).
 */
export interface AxisRates {
  rcRate: number;
  rate: number;
  expo: number;
}

export interface RateProfile {
  name: string;
  type: RatesType;
  quickRcExpo: boolean; // Betaflight `quickrates_rc_expo` (CLI only; default OFF)
  roll: AxisRates;
  pitch: AxisRates;
  yaw: AxisRates;
}

/** Pilot-convention per-axis values (deg or deg/s; + = same sign as the stick). */
export type PilotAxes = Record<RateAxis, number>;

export const MAX_RATE = 1998; // Betaflight setpoint limit (also the default rate_limit)
const axis = (rcRate: number, rate: number, expo: number): AxisRates => ({ rcRate, rate, expo });

/** Betaflight defaults: Actual, centre 70, max 670, expo 0 on every axis (src/main/fc/controlrate_profile.c). */
export const BETAFLIGHT_DEFAULT: RateProfile = {
  name: 'Betaflight default', type: 'actual', quickRcExpo: false, roll: axis(70, 670, 0), pitch: axis(70, 670, 0), yaw: axis(70, 670, 0),
};
/** The Phase 2 linear rates, kept as a profile so earlier recordings stay comparable. */
export const LINEAR_PHASE2: RateProfile = {
  name: 'Linear 600/600/400', type: 'linear', quickRcExpo: false, roll: axis(0, 600, 0), pitch: axis(0, 600, 0), yaw: axis(0, 400, 0),
};

/** Configurator column limits [min, max] per type (firmware ratesSettingLimits, in display units). */
export const RATE_LIMITS: Record<RatesType, Record<keyof AxisRates, readonly [number, number]>> = {
  actual: { rcRate: [10, 2000], rate: [0, 2000], expo: [0, 1] },
  betaflight: { rcRate: [0.01, 2.55], rate: [0, 1], expo: [0, 1] },
  quick: { rcRate: [0.01, 2.55], rate: [0, 2000], expo: [0, 1] },
  kiss: { rcRate: [0.01, 2.55], rate: [0, 0.99], expo: [0, 1] },
  raceflight: { rcRate: [10, 2000], rate: [0, 255], expo: [0, 100] },
  linear: { rcRate: [0, MAX_RATE], rate: [1, MAX_RATE], expo: [0, 1] },
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const superFactor = (x: number) => 1 / clamp(1 - x, 0.01, 1);

/**
 * Stick u (−1..1) → deg/s, transcribed from Betaflight src/main/fc/rc.c (apply*Rates); the
 * Configurator units are converted back to the stored firmware values first.
 */
export function axisRate(u: number, profile: RateProfile, which: RateAxis): number {
  const a = profile[which];
  const x = Math.abs(u);
  let rate: number;
  switch (profile.type) {
    case 'linear':
      rate = u * a.rate;
      break;
    case 'actual': // rate = u·c + max(0, m − c)·|u|·(u⁵·e + u·(1 − e))
      rate = u * a.rcRate + Math.max(0, a.rate - a.rcRate) * x * (u ** 5 * a.expo + u * (1 - a.expo));
      break;
    case 'betaflight': {
      const c = a.expo ? u * x ** 3 * a.expo + u * (1 - a.expo) : u;
      const rc = a.rcRate > 2 ? a.rcRate + 14.54 * (a.rcRate - 2) : a.rcRate; // RC_RATE_INCREMENTAL
      rate = 200 * rc * c * (a.rate ? superFactor(x * a.rate) : 1);
      break;
    }
    case 'raceflight': {
      const c = (1 + 0.01 * a.expo * (u * u - 1)) * u;
      rate = a.rcRate * c * (1 + x * a.rate * 0.01);
      break;
    }
    case 'kiss': {
      const c = (u ** 3 * a.expo + u * (1 - a.expo)) * (a.rcRate / 10);
      rate = 2000 * superFactor(x * a.rate) * c;
      break;
    }
    case 'quick': {
      const rc = Math.trunc(Math.round(a.rcRate * 100) * 2); // firmware: rcRates × 2, integer °/s
      const max = Math.max(a.rate, rc);
      const sf = (max / rc - 1) / (max / rc);
      if (profile.quickRcExpo) rate = (u ** 3 * a.expo + u * (1 - a.expo)) * rc * superFactor(x * sf);
      else rate = u * rc * superFactor((x ** 3 * a.expo + x * (1 - a.expo)) * sf);
      break;
    }
  }
  return clamp(rate, -MAX_RATE, MAX_RATE);
}

/** Rate at full stick, deg/s (Configurator's "Max Vel" column). */
export const maxRate = (p: RateProfile, which: RateAxis): number => axisRate(1, p, which);

/**
 * Stick → body-frame angular-velocity target in rad/s.
 * Body frame: +X right, +Y up, −Z forward (nose). Signs follow the right-hand rule:
 * pitch stick forward = nose down = −X, roll right = right side down = −Z, yaw right = −Y.
 */
export function rateTarget(frame: ControlFrame, p: RateProfile): Vec3 {
  return {
    x: -axisRate(frame.pitch, p, 'pitch') * DEG,
    y: -axisRate(frame.yaw, p, 'yaw') * DEG,
    z: -axisRate(frame.roll, p, 'roll') * DEG,
  };
}

/** Body rates expressed the way a pilot reads them (deg/s, + = same sign as the stick). */
export function pilotRates(bodyRad: Vec3): PilotAxes {
  return { pitch: -bodyRad.x / DEG, yaw: -bodyRad.y / DEG, roll: -bodyRad.z / DEG };
}

/** Returns a reason when the profile cannot be used, else null. */
export function rateProfileProblem(p: RateProfile): string | null {
  if (!RATES_TYPES.includes(p.type)) return t('rates.unknownType', { type: String(p.type) });
  const limits = RATE_LIMITS[p.type];
  for (const k of RATE_AXES) {
    const a = p[k];
    if (!a) return t('rates.range', { axis: k, field: 'rate', min: 0, max: 0 });
    for (const f of ['rcRate', 'rate', 'expo'] as const) {
      const [lo, hi] = limits[f];
      if (!(Number.isFinite(a[f]) && a[f] >= lo && a[f] <= hi)) return t('rates.range', { axis: k, field: RATE_LABELS[p.type][f], min: lo, max: hi });
    }
  }
  return null;
}

/** Column names exactly as Betaflight Configurator shows them for each type. */
export const RATE_LABELS: Record<RatesType, Record<keyof AxisRates, string>> = {
  actual: { rcRate: 'Center Sensitivity', rate: 'Max Rate', expo: 'Expo' },
  betaflight: { rcRate: 'RC Rate', rate: 'Super Rate', expo: 'RC Expo' },
  quick: { rcRate: 'RC Rate', rate: 'Max Rate', expo: 'Expo' },
  kiss: { rcRate: 'RC Rate', rate: 'Rate', expo: 'RC Curve' },
  raceflight: { rcRate: 'Rate', rate: 'Acro+', expo: 'Expo' },
  linear: { rcRate: '—', rate: 'Max Rate', expo: '—' },
};

/** Stick value whose rate equals `dps` (rates are monotonic in the stick). */
export function stickForRate(dps: number, profile: RateProfile, which: RateAxis): number {
  let lo = -1;
  let hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (axisRate(mid, profile, which) < dps) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
