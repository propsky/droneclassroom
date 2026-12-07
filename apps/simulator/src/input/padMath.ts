// 搖桿輸入純函式（零 DOM / 零 Gamepad API）— 供 gamepad.ts / calibration.ts / index.ts 共用與 Vitest 驗證。
// 死區縮放見 StickCurve.applyDeadband（ShramkoGSFPV MIT，Copyright (c) 2026 Andrii Shramko）。
import { StickCurve } from './stickCurve';

export interface StickAxes {
  throttle: number;
  yaw: number;
  pitch: number;
  roll: number;
}

export interface UrlPresetOverrides {
  buttonMap?: { takeoff: number; land: number; reset: number };
  invertThrottle?: boolean;
  invertPitch?: boolean;
  deadzone?: number;
}

/** 中心兩側各自的行程（「量行程」時記下）。缺少或 ≤ 0 的一側改用對稱的 range。 */
export interface AxisSpans {
  below?: number;
  above?: number;
}

/**
 * 單軸：(raw - center) / 行程 → clamp → 死區。
 * 有量過行程時中心兩側分開算（中心偏一點的搖桿，短的那側推到底也是 ±1）；
 * 沒量過（舊存檔、簡易模式）時照舊用對稱的 range，行為完全不變。
 * 死區內為 0；死區外扣除後再縮放，滿舵仍為 ±1。
 */
export function normalizeGamepadAxis(
  raw: number,
  center: number,
  range: number,
  deadzone: number,
  spans?: AxisSpans,
): number {
  const dev = raw - center;
  const side = dev >= 0 ? spans?.above : spans?.below;
  const span = side !== undefined && Number.isFinite(side) && side > 0 ? side : range || 1;
  const norm = dev / span;
  const clamped = Math.max(-1, Math.min(1, norm));
  return StickCurve.applyDeadband(clamped, deadzone);
}

/** 行程下限：和舊的對稱 range 保底相同，量得很短的軸不會變得比以前敏感 */
export const MIN_AXIS_SPAN = 0.5;

/**
 * 按下「量行程」時搖桿若停在一端（離端點不到總行程的這個比例），
 * 多半是不會回中的油門桿，中心改用兩端中間。
 */
export const AT_END_FRACTION = 0.15;
/** 總行程不到這個值就不改中心（根本沒推，無從判斷） */
export const RECENTER_MIN_TRAVEL = 0.5;

export interface EndpointResult {
  center: number;
  /** 中心是否改成兩端中間 */
  recentered: boolean;
  /** 對稱 range（舊公式：兩側取大、保底 MIN_AXIS_SPAN），給沒有讀兩側欄位的程式用 */
  range: number;
  below: number;
  above: number;
}

/**
 * 「量行程」結算：pressCenter 是按下時的位置，lo / hi 是這段期間看到的兩端。
 * 1. 中心停在一端（不回中的油門）→ 改用兩端中間，中間位置才是定高。
 * 2. 中心兩側各自記行程，各自保底 MIN_AXIS_SPAN。
 */
export function settleEndpoints(pressCenter: number, lo: number, hi: number): EndpointResult {
  let center = pressCenter;
  let recentered = false;
  const travel = hi - lo;
  if (Number.isFinite(travel) && travel >= RECENTER_MIN_TRAVEL) {
    const edge = travel * AT_END_FRACTION;
    if (center - lo < edge || hi - center < edge) {
      center = (lo + hi) / 2;
      recentered = true;
    }
  }
  const belowRaw = Number.isFinite(lo) ? Math.max(0, center - lo) : 0;
  const aboveRaw = Number.isFinite(hi) ? Math.max(0, hi - center) : 0;
  return {
    center,
    recentered,
    range: Math.max(MIN_AXIS_SPAN, belowRaw, aboveRaw),
    below: Math.max(MIN_AXIS_SPAN, belowRaw),
    above: Math.max(MIN_AXIS_SPAN, aboveRaw),
  };
}

/** 校正精靈結算：每軸 range 取 center 兩側最大飄移，保底 0.5 */
export function computeCalibRanges(center: number[], min: number[], max: number[]): number[] {
  const newRange = [1, 1, 1, 1];
  for (let i = 0; i < 4; i++) {
    const c = center[i] ?? 0;
    const downRange = Math.abs((min[i] ?? 0) - c);
    const upRange = Math.abs((max[i] ?? 0) - c);
    newRange[i] = Math.max(downRange, upRange, 0.5);
  }
  return newRange;
}

/** 搖桿來源互斥：Gamepad > BLE > 虛擬搖桿；校正中全零 */
export function resolveStickSource(opts: {
  calibrating: boolean;
  gamepadConnected: boolean;
  gamepad: StickAxes;
  ble: StickAxes | null;
  virtual: StickAxes;
}): StickAxes {
  if (opts.calibrating) return { throttle: 0, yaw: 0, pitch: 0, roll: 0 };
  if (opts.gamepadConnected) return opts.gamepad;
  if (opts.ble) return opts.ble;
  return opts.virtual;
}

/** URL 快速 preset（?map=switch / ?map=ipega / ?inv= / ?dz=） */
export function urlPresetOverrides(search: string): UrlPresetOverrides {
  const q = new URLSearchParams(search);
  const out: UrlPresetOverrides = {};
  const map = q.get('map');
  if (map === 'switch') {
    out.buttonMap = { takeoff: 1, land: 0, reset: 3 };
  } else if (map === 'ipega') {
    out.invertThrottle = true;
    out.buttonMap = { takeoff: 9, land: 8, reset: 0 };
  }
  const inv = q.get('inv');
  if (inv === 'y' || inv === '1') {
    out.invertThrottle = true;
    out.invertPitch = true;
  }
  const dz = parseFloat(q.get('dz') ?? '');
  if (!Number.isNaN(dz) && dz > 0) out.deadzone = dz;
  return out;
}

export function applyDeadzone(value: number, deadzone: number): number {
  return Math.abs(value) < deadzone ? 0 : value;
}

/** 按鍵邊緣偵測（BLE / Gamepad 共用） */
export function detectButtonEdge(current: boolean, previous: boolean): boolean {
  return current && !previous;
}
