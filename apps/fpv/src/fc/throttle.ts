import { t } from '../i18n/i18n';

/** Betaflight 2025.12 and later: Bézier curve with a separate hover point; 4.5 and earlier: cubic expo. */
export const THROTTLE_CURVES = ['bezier', 'legacy'] as const;
export type ThrottleCurveVersion = (typeof THROTTLE_CURVES)[number];
export const THROTTLE_LIMIT_TYPES = ['off', 'scale', 'clip'] as const;
export type ThrottleLimitType = (typeof THROTTLE_LIMIT_TYPES)[number];

/** Throttle settings in Betaflight Configurator units (Rateprofile Settings → Throttle). */
export interface ThrottleSettings {
  curve: ThrottleCurveVersion;
  mid: number; // Throttle MID, 0..1: stick position of the hover point (thr_mid)
  hover: number; // Throttle Hover, 0..1: output at MID (thr_hover, 2025.12+; legacy = mid)
  expo: number; // Throttle EXPO, 0..1: flattening around MID (thr_expo)
  limitType: ThrottleLimitType; // throttle_limit_type
  limitPercent: number; // throttle_limit_percent, 25..100
}

export const DEFAULT_THROTTLE: ThrottleSettings = { curve: 'bezier', mid: 0.5, hover: 0.5, expo: 0, limitType: 'off', limitPercent: 100 };

const bezier = (t: number, a: number, b: number, c: number) => (1 - t) ** 2 * a + 2 * (1 - t) * t * b + t * t * c;

/** Firmware lookup table point at stick x (Betaflight src/main/fc/rc.c initRcProcessing). */
function tablePoint(x: number, s: ThrottleSettings): number {
  if (s.curve === 'legacy') { // 4.5: out = mid + d·(1 − e + e·d²/y²), d = x − mid, y = the side's span
    const d = x - s.mid;
    const y = d > 0 ? 1 - s.mid : d < 0 ? s.mid : 1;
    return s.mid + d * (1 - s.expo + (s.expo * d * d) / (y * y));
  }
  // 2025.12+: two quadratic Béziers (0,0) → (mid, hover) → (1,1); x is linear in the parameter.
  if (x <= s.mid) return bezier(x / s.mid, 0, s.hover * 0.5 * (1 + s.expo), s.hover);
  return bezier((x - s.mid) / (1 - s.mid), s.hover, 1 + (s.hover - 1) * 0.5 * (1 + s.expo), 1);
}

/** Points in the firmware table: 11 (every 10 %) in 4.5, 12 in 2025.12+; values between are interpolated. */
const POINTS: Record<ThrottleCurveVersion, number> = { legacy: 11, bezier: 12 };

/** Stick (0..1) → throttle output (0..1): the firmware's table and interpolation, then throttle limit. */
export function throttleCurve(stick: number, s: ThrottleSettings): number {
  const n = POINTS[s.curve] - 1;
  const scaled = Math.max(0, Math.min(1, stick)) * n;
  const i = Math.min(Math.floor(scaled), n - 1);
  const a = tablePoint(i / n, s);
  const out = a + (scaled - i) * (tablePoint((i + 1) / n, s) - a);
  if (s.limitPercent >= 100) return out;
  if (s.limitType === 'scale') return out * (s.limitPercent / 100);
  if (s.limitType === 'clip') return Math.min(out, s.limitPercent / 100);
  return out;
}

/** Stick position that gives `output` (the curve never decreases); null if out of reach. */
export function stickFor(output: number, s: ThrottleSettings): number | null {
  if (output < throttleCurve(0, s) || output > throttleCurve(1, s)) return null;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (throttleCurve(mid, s) < output) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function throttleProblem(s: ThrottleSettings): string | null {
  const ok = (v: number, lo: number, hi: number) => Number.isFinite(v) && v >= lo && v <= hi;
  if (!THROTTLE_CURVES.includes(s.curve)) return t('throttle.curve');
  if (!ok(s.mid, 0.05, 0.95)) return t('throttle.mid');
  if (!ok(s.hover, 0.05, 0.95)) return t('throttle.hover');
  if (!ok(s.expo, 0, 1)) return t('throttle.expo');
  if (!THROTTLE_LIMIT_TYPES.includes(s.limitType) || !ok(s.limitPercent, 25, 100)) return t('throttle.limit');
  return null;
}
