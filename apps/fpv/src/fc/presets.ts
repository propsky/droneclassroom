import { hoverThrottle, type DroneSpec } from '../config/drone';
import type { FcSettings } from './command';
import { BETAFLIGHT_DEFAULT, type AxisRates, type RateProfile } from './rates';
import { DEFAULT_THROTTLE, throttleCurve, type ThrottleSettings } from './throttle';

/**
 * CREAFLY：一鍵套用的 Rates 起點（Betaflight Actual 類型：中心靈敏度 °/s、最大轉速 °/s、Expo）。
 * 是常見手感的起點，不是標準答案；套用後表格裡的數字照樣可以再調。
 * 招式的示範與判定是照 Betaflight 預設調的（見 demoTuned），其他起點是給自由飛行找手感用。
 */
export const RATE_PRESET_IDS = ['beginner', 'cinematic', 'default', 'race'] as const;
export type RatePresetId = (typeof RATE_PRESET_IDS)[number];

const a = (rcRate: number, rate: number, expo: number): AxisRates => ({ rcRate, rate, expo });

/** [橫滾/俯仰, 偏航]：偏航通常比較慢。 */
const PRESET_AXES: Record<RatePresetId, readonly [AxisRates, AxisRates]> = {
  beginner: [a(50, 500, 0.3), a(50, 400, 0.3)], // 中間鈍、推到底也比較慢：小修正不會晃，翻滾來得及看
  cinematic: [a(40, 450, 0.55), a(40, 300, 0.5)], // 中間很鈍：空拍的小修正很平順
  default: [a(70, 670, 0), a(70, 670, 0)], // Betaflight 預設
  race: [a(120, 800, 0.25), a(120, 670, 0.2)], // 中間就很靈敏，過彎反應快
};

/** 把目前的設定檔換成某個起點（保留在哪一格、改名成起點的名字）。 */
export function applyRatePreset(p: RateProfile, id: RatePresetId, name: string): RateProfile {
  const [rp, yaw] = PRESET_AXES[id];
  return { ...p, name, type: 'actual', quickRcExpo: false, roll: { ...rp }, pitch: { ...rp }, yaw: { ...yaw } };
}

/** 目前的設定檔是不是正好等於某個起點（介面標出「目前」用）。 */
export function matchingRatePreset(p: RateProfile): RatePresetId | null {
  if (p.type !== 'actual') return null;
  return RATE_PRESET_IDS.find((id) => {
    const [rp, yaw] = PRESET_AXES[id];
    return sameAxis(p.roll, rp) && sameAxis(p.pitch, rp) && sameAxis(p.yaw, yaw);
  }) ?? null;
}

/**
 * 「搖桿中間＝懸停」：Betaflight 的 Throttle MID ＝ 0.5、Throttle Hover ＝ 這台機體實際懸停需要的輸出，
 * 中間附近再加一點 EXPO，在中間上下微調高度更細。油門上限照舊。
 */
export function hoverAtCentre(s: ThrottleSettings, drone: DroneSpec, expo = 0.3): ThrottleSettings {
  const hover = Math.round(Math.min(0.95, Math.max(0.05, hoverThrottle(drone))) * 100) / 100;
  return { ...s, curve: 'bezier', mid: 0.5, hover, expo };
}

/** 恢復線性（搖桿多少、輸出就多少）。油門上限照舊。 */
export const linearThrottle = (s: ThrottleSettings): ThrottleSettings => ({ ...s, curve: 'bezier', mid: 0.5, hover: 0.5, expo: 0 });

const sameAxis = (x: AxisRates, y: AxisRates) => x.rcRate === y.rcRate && x.rate === y.rate && x.expo === y.expo;

/**
 * 示範與判定是不是照這組設定調的：Betaflight 預設 rates（Actual 70／670／0）加線性油門、不限油門。
 * 其他設定下示範的搖桿照樣依你的 rates 算，但有些招式（橫滾類、空翻接偏航…）會飛不完或過不了門檻。
 */
export function demoTuned(fc: FcSettings): boolean {
  const r = fc.rates;
  const ratesOk = r.type === BETAFLIGHT_DEFAULT.type && sameAxis(r.roll, BETAFLIGHT_DEFAULT.roll) && sameAxis(r.pitch, BETAFLIGHT_DEFAULT.pitch) && sameAxis(r.yaw, BETAFLIGHT_DEFAULT.yaw);
  const linear = [0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 1].every((x) => Math.abs(throttleCurve(x, fc.throttle) - throttleCurve(x, DEFAULT_THROTTLE)) < 1e-9);
  return ratesOk && linear;
}
