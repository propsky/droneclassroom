import { describe, expect, it } from 'vitest';
import {
  applyDeadzone,
  computeCalibRanges,
  detectButtonEdge,
  normalizeGamepadAxis,
  settleEndpoints,
  MIN_AXIS_SPAN,
  resolveStickSource,
  urlPresetOverrides,
} from './padMath';

describe('normalizeGamepadAxis', () => {
  it('死區為 0 時置中直通，並夾在 ±1', () => {
    expect(normalizeGamepadAxis(0.5, 0, 1, 0)).toBe(0.5);
    expect(normalizeGamepadAxis(-0.8, 0, 1, 0)).toBe(-0.8);
    expect(normalizeGamepadAxis(1.5, 0, 1, 0)).toBe(1);
    expect(normalizeGamepadAxis(-2, 0, 1, 0)).toBe(-1);
  });

  it('死區內與邊界回傳 0', () => {
    expect(normalizeGamepadAxis(0.05, 0, 1, 0.1)).toBe(0);
    expect(normalizeGamepadAxis(-0.05, 0, 1, 0.1)).toBe(0);
    expect(normalizeGamepadAxis(0.1, 0, 1, 0.1)).toBe(0);
    expect(normalizeGamepadAxis(-0.1, 0, 1, 0.1)).toBe(0);
  });

  it('死區外扣除再縮放，滿舵仍為 ±1', () => {
    // (0.5 - 0.1) / 0.9
    expect(normalizeGamepadAxis(0.5, 0, 1, 0.1)).toBeCloseTo(0.4 / 0.9, 12);
    // (0.8 - 0.1) / 0.9
    expect(normalizeGamepadAxis(-0.8, 0, 1, 0.1)).toBeCloseTo(-0.7 / 0.9, 12);
    expect(normalizeGamepadAxis(1, 0, 1, 0.1)).toBe(1);
    expect(normalizeGamepadAxis(-1, 0, 1, 0.1)).toBe(-1);
    // 0.75 與 0.5 都是二進位精確：(0.75 - 0.5) / 0.5 = 0.5
    expect(normalizeGamepadAxis(0.75, 0, 1, 0.5)).toBe(0.5);
    expect(normalizeGamepadAxis(-0.75, 0, 1, 0.5)).toBe(-0.5);
  });

  it('套用 center / range 校正後再縮放死區', () => {
    // (0.2 - 0.1) / 0.5 = 0.2；(0.2 - 0.05) / 0.95
    expect(normalizeGamepadAxis(0.2, 0.1, 0.5, 0.05)).toBeCloseTo(0.15 / 0.95, 12);
    expect(normalizeGamepadAxis(0.6, 0.1, 0.5, 0.2)).toBe(1);
    expect(normalizeGamepadAxis(1.5, 0, 1, 0)).toBe(1);
    expect(normalizeGamepadAxis(-2, 0, 1, 0)).toBe(-1);
  });

  it('死區 ≥ 1 時整段為 0', () => {
    expect(normalizeGamepadAxis(1, 0, 1, 1)).toBe(0);
    expect(normalizeGamepadAxis(-0.4, 0, 1, 1.5)).toBe(0);
  });
});

describe('computeCalibRanges', () => {
  it('取 center 兩側最大飄移', () => {
    const ranges = computeCalibRanges([0.1, 0, 0, 0], [-0.5, 0, 0, 0], [0.9, 0, 0, 0]);
    expect(ranges[0]).toBeCloseTo(0.8);
  });

  it('無資料軸保底 0.5', () => {
    expect(computeCalibRanges([0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0])).toEqual([
      0.5, 0.5, 0.5, 0.5,
    ]);
  });
});

describe('resolveStickSource', () => {
  const gp = { throttle: 1, yaw: 0, pitch: 0, roll: 0 };
  const ble = { throttle: 0, yaw: 1, pitch: 0, roll: 0 };
  const vs = { throttle: 0, yaw: 0, pitch: 1, roll: 0 };

  it('校正中回傳全零', () => {
    expect(
      resolveStickSource({
        calibrating: true,
        gamepadConnected: true,
        gamepad: gp,
        ble,
        virtual: vs,
      }),
    ).toEqual({ throttle: 0, yaw: 0, pitch: 0, roll: 0 });
  });

  it('Gamepad 優先於 BLE 與虛擬搖桿', () => {
    expect(
      resolveStickSource({
        calibrating: false,
        gamepadConnected: true,
        gamepad: gp,
        ble,
        virtual: vs,
      }),
    ).toBe(gp);
  });

  it('BLE 優先於虛擬搖桿', () => {
    expect(
      resolveStickSource({
        calibrating: false,
        gamepadConnected: false,
        gamepad: gp,
        ble,
        virtual: vs,
      }),
    ).toBe(ble);
  });

  it('僅虛擬搖桿時回傳 virtual', () => {
    expect(
      resolveStickSource({
        calibrating: false,
        gamepadConnected: false,
        gamepad: gp,
        ble: null,
        virtual: vs,
      }),
    ).toBe(vs);
  });
});

describe('urlPresetOverrides', () => {
  it('Switch Pro 按鍵', () => {
    expect(urlPresetOverrides('?map=switch').buttonMap).toEqual({
      takeoff: 1,
      land: 0,
      reset: 3,
    });
  });

  it('iPega 反轉 + 按鍵', () => {
    const o = urlPresetOverrides('?map=ipega');
    expect(o.invertThrottle).toBe(true);
    expect(o.buttonMap).toEqual({ takeoff: 9, land: 8, reset: 0 });
  });

  it('inv 與 dz', () => {
    const o = urlPresetOverrides('?inv=y&dz=0.15');
    expect(o.invertThrottle).toBe(true);
    expect(o.invertPitch).toBe(true);
    expect(o.deadzone).toBe(0.15);
  });
});

describe('applyDeadzone', () => {
  it('小於死區归零', () => {
    expect(applyDeadzone(0.05, 0.08)).toBe(0);
    expect(applyDeadzone(-0.07, 0.08)).toBe(0);
  });
});

describe('detectButtonEdge', () => {
  it('僅在 false→true 時觸發', () => {
    expect(detectButtonEdge(true, false)).toBe(true);
    expect(detectButtonEdge(true, true)).toBe(false);
    expect(detectButtonEdge(false, false)).toBe(false);
  });
});

describe('normalizeGamepadAxis 兩側行程', () => {
  it('沒給兩側行程時和舊公式完全相同', () => {
    for (const raw of [-1, -0.37, 0, 0.2, 0.8, 1.3]) {
      expect(normalizeGamepadAxis(raw, 0.1, 0.9, 0.05, undefined)).toBe(normalizeGamepadAxis(raw, 0.1, 0.9, 0.05));
      expect(normalizeGamepadAxis(raw, 0.1, 0.9, 0.05, {})).toBe(normalizeGamepadAxis(raw, 0.1, 0.9, 0.05));
    }
  });

  it('中心以下、以上各用自己的行程', () => {
    const spans = { below: 0.9, above: 0.5 };
    expect(normalizeGamepadAxis(-0.8, 0.1, 0.9, 0, spans)).toBeCloseTo(-1);
    expect(normalizeGamepadAxis(0.6, 0.1, 0.9, 0, spans)).toBeCloseTo(1);
    expect(normalizeGamepadAxis(0.35, 0.1, 0.9, 0, spans)).toBeCloseTo(0.5);
  });

  it('某一側是 0、負數或 NaN 時，那一側退回對稱 range', () => {
    expect(normalizeGamepadAxis(0.5, 0, 1, 0, { below: 0.5, above: 0 })).toBeCloseTo(0.5);
    expect(normalizeGamepadAxis(0.5, 0, 1, 0, { above: -1 })).toBeCloseTo(0.5);
    expect(normalizeGamepadAxis(-0.5, 0, 1, 0, { below: Number.NaN })).toBeCloseTo(-0.5);
    expect(normalizeGamepadAxis(-0.25, 0, 1, 0, { below: 0.5 })).toBeCloseTo(-0.5);
  });
});

describe('settleEndpoints', () => {
  it('會回中的搖桿：中心不動，兩側分開記', () => {
    const r = settleEndpoints(0.1, -0.8, 1);
    expect(r.recentered).toBe(false);
    expect(r.center).toBeCloseTo(0.1);
    expect(r.below).toBeCloseTo(0.9);
    expect(r.above).toBeCloseTo(0.9);
    expect(r.range).toBeCloseTo(0.9);
  });

  it('按下時停在最低或最高（不回中的油門）：中心改成兩端中間', () => {
    for (const press of [1, -1, 0.75, -0.75]) {
      const r = settleEndpoints(press, -1, 1);
      expect(r.recentered).toBe(true);
      expect(r.center).toBeCloseTo(0);
      expect(r.below).toBeCloseTo(1);
      expect(r.above).toBeCloseTo(1);
    }
  });

  it('離端點剛好 15% 以上就不改中心', () => {
    // 總行程 2，15% = 0.3；離最高 0.31 → 不改
    expect(settleEndpoints(0.69, -1, 1).recentered).toBe(false);
    expect(settleEndpoints(0.71, -1, 1).recentered).toBe(true);
  });

  it('幾乎沒推（總行程 < 0.5）時不改中心，行程保底', () => {
    const r = settleEndpoints(0.2, 0.1, 0.3);
    expect(r.recentered).toBe(false);
    expect(r.center).toBeCloseTo(0.2);
    expect(r.below).toBe(MIN_AXIS_SPAN);
    expect(r.above).toBe(MIN_AXIS_SPAN);
    expect(r.range).toBe(MIN_AXIS_SPAN);
  });

  it('對稱 range 與舊公式相同（兩側取大、保底 0.5）', () => {
    const r = settleEndpoints(0, -0.6, 0.9);
    expect(r.range).toBeCloseTo(0.9);
    expect(r.below).toBeCloseTo(0.6);
    expect(r.above).toBeCloseTo(0.9);
  });

  it('只往一側推、另一側沒動：沒動的那側保底，不會除以 0', () => {
    const r = settleEndpoints(0, 0, 0.3); // 行程 0.3 < 0.5，不改中心
    expect(r.below).toBe(MIN_AXIS_SPAN);
    expect(Number.isFinite(normalizeGamepadAxis(-0.1, r.center, r.range, 0, r))).toBe(true);
  });
});
