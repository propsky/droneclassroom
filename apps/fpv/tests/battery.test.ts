import { describe, expect, it } from 'vitest';
import { DEFAULT_DRONE, hoverThrottle, maxThrustN, thrustN } from '../src/config/drone';
import { batteryStep, DEFAULT_BATTERY, fullBattery, restCellVolts, thrustFactor, type BatteryState } from '../src/physics/battery';
import { DEFAULT_SETTINGS, validateSettings, activeBattery } from '../src/config/settings';
import { FlightSim } from '../src/sim/flight-sim';
import { InputTimeline } from '../src/sim/input-timeline';
import { ARENAS } from '../src/physics/arena';
import { FC } from './helpers';
import type { ControlFrame } from '../src/input/types';

const hoverN = thrustN(DEFAULT_DRONE, hoverThrottle(DEFAULT_DRONE));
const drain = (b: BatteryState, thrust: number, seconds: number) => {
  for (let i = 0; i < seconds * 100; i++) b = batteryStep(b, DEFAULT_BATTERY, thrust, DEFAULT_DRONE, 0.01);
  return b;
};

describe('CREAFLY：擬真電池', () => {
  it('鋰聚放電曲線：滿電 4.2 V、空 3.27 V，中間單調', () => {
    expect(restCellVolts(1)).toBeCloseTo(4.2);
    expect(restCellVolts(0)).toBeCloseTo(3.27);
    for (let s = 0; s < 1; s += 0.05) expect(restCellVolts(s + 0.05)).toBeGreaterThanOrEqual(restCellVolts(s));
  });

  it('6S 1300：懸停約 12 A、全油門約 130 A；猛推時電壓被拉下來，推力跟著少', () => {
    const full = fullBattery(DEFAULT_BATTERY);
    const hover = batteryStep(full, DEFAULT_BATTERY, hoverN, DEFAULT_DRONE, 0.002);
    const punch = batteryStep(full, DEFAULT_BATTERY, maxThrustN(DEFAULT_DRONE), DEFAULT_DRONE, 0.002);
    expect(hover.amps).toBeGreaterThan(9);
    expect(hover.amps).toBeLessThan(15);
    expect(punch.amps).toBeGreaterThan(110);
    expect(punch.amps).toBeLessThan(160);
    expect(punch.volts / 6).toBeLessThan(hover.volts / 6 - 0.3); // 壓降
    expect(thrustFactor(hover, DEFAULT_BATTERY)).toBeGreaterThan(0.98); // 滿電懸停：跟原作幾乎一樣
    expect(thrustFactor(punch, DEFAULT_BATTERY)).toBeLessThan(0.85);
  });

  it('一直懸停大約 5–7 分鐘用掉一顆；越用電壓越低，推力越小', () => {
    const b = drain(fullBattery(DEFAULT_BATTERY), hoverN, 300);
    expect(b.usedMah).toBeGreaterThan(800);
    expect(b.usedMah).toBeLessThan(1300);
    expect(thrustFactor(b, DEFAULT_BATTERY)).toBeLessThan(thrustFactor(batteryStep(fullBattery(DEFAULT_BATTERY), DEFAULT_BATTERY, hoverN, DEFAULT_DRONE, 0.01), DEFAULT_BATTERY));
  });

  it('設定：預設關；舊存檔沒有電池欄位也讀得進來（關）；不合理的值擋下', () => {
    expect(activeBattery(DEFAULT_SETTINGS)).toBeUndefined();
    const { battery: _b, ...old } = DEFAULT_SETTINGS;
    expect(validateSettings(old)).toMatchObject({ battery: { enabled: false } });
    expect(activeBattery({ ...DEFAULT_SETTINGS, battery: { enabled: true, cells: 4, capacityMah: 1500 } })).toEqual({ cells: 4, capacityMah: 1500 });
    expect(typeof validateSettings({ ...DEFAULT_SETTINGS, battery: { enabled: true, cells: 3, capacityMah: 1300 } })).toBe('string');
  });

  it('飛起來：開電池時同樣油門爬得比較慢（壓降），樣本帶著電壓與 mAh；關著跟原作一模一樣', () => {
    const tl = new InputTimeline();
    for (let t = 0; t < 3000; t += 4) tl.push({ t, roll: 0, pitch: 0, yaw: 0, throttle: 0.9, arm: true, mode: 'acro' } satisfies ControlFrame);
    const fly = (battery?: typeof DEFAULT_BATTERY) => {
      const sim = new FlightSim({ drone: DEFAULT_DRONE, arena: ARENAS.grass, fc: FC, battery });
      sim.advanceTo(3000, tl);
      return sim.latest;
    };
    const off = fly();
    const on = fly(DEFAULT_BATTERY);
    expect(off.battery).toBeUndefined();
    expect(on.battery!.usedMah).toBeGreaterThan(50);
    expect(on.battery!.cells).toBe(6);
    expect(on.state.pos.y).toBeLessThan(off.state.pos.y - 1);
  });
});

describe('CREAFLY：示範一律滿電、不壓降', () => {
  it('看示範時不帶電池；自己練習時帶', async () => {
    const { Session } = await import('../src/training/session');
    const { skillById } = await import('../src/skills/catalog');
    const { NO_WIND } = await import('../src/physics/wind');
    const cfg = { drone: DEFAULT_DRONE, arena: ARENAS.grass, fc: FC, skill: skillById('backflip'), segment: 'prep', speed: 1, startAltitude: 10,
      punchThrottle: null, wind: NO_WIND, mistake: null, side: null, battery: DEFAULT_BATTERY } as const;
    expect(new Session({ ...cfg, mode: 'demo' }).latest.battery).toBeUndefined();
    expect(new Session({ ...cfg, mode: 'practice' }).latest.battery).toMatchObject({ usedMah: 0, cells: 6 });
  });
});
