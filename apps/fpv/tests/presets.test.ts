import { describe, expect, it } from 'vitest';
import { DEFAULT_DRONE, hoverThrottle } from '../src/config/drone';
import { hoverStick } from '../src/fc/command';
import { applyRatePreset, demoTuned, hoverAtCentre, linearThrottle, matchingRatePreset, RATE_PRESET_IDS } from '../src/fc/presets';
import { BETAFLIGHT_DEFAULT, maxRate, rateProfileProblem } from '../src/fc/rates';
import { DEFAULT_THROTTLE, throttleCurve, throttleProblem } from '../src/fc/throttle';
import { FLYABLE } from '../src/skills/catalog';
import { ARENAS } from '../src/physics/arena';
import type { Side } from '../src/skills/types';

describe('CREAFLY：Rates 一鍵起點', () => {
  it.each(RATE_PRESET_IDS)('%s：數字在 Betaflight 的範圍內，套用後認得出是哪一個', (id) => {
    const p = applyRatePreset(BETAFLIGHT_DEFAULT, id, id);
    expect(rateProfileProblem(p)).toBeNull();
    expect(matchingRatePreset(p)).toBe(id);
    expect(matchingRatePreset({ ...p, roll: { ...p.roll, expo: 0.99 } })).toBeNull();
  });

  it('由慢到快：新手 < Betaflight 預設 < 競速；預設就是 Betaflight 出廠值', () => {
    const full = (id: (typeof RATE_PRESET_IDS)[number]) => maxRate(applyRatePreset(BETAFLIGHT_DEFAULT, id, id), 'roll');
    expect(full('beginner')).toBeLessThan(full('default'));
    expect(full('default')).toBeLessThan(full('race'));
    expect(matchingRatePreset(BETAFLIGHT_DEFAULT)).toBe('default');
  });
});

describe('CREAFLY：搖桿中間＝懸停', () => {
  it('中間的輸出就是這台機體懸停要的油門，飛控算出的懸停搖桿也在中間', () => {
    const thr = hoverAtCentre(DEFAULT_THROTTLE, DEFAULT_DRONE);
    expect(throttleProblem(thr)).toBeNull();
    expect(throttleCurve(0.5, thr)).toBeCloseTo(hoverThrottle(DEFAULT_DRONE), 1); // 韌體查表 12 點內插，中間差約 1%
    expect(hoverStick({ rates: BETAFLIGHT_DEFAULT, throttle: thr }, DEFAULT_DRONE)).toBeCloseTo(0.5, 1);
    expect([throttleCurve(0, thr), throttleCurve(1, thr)]).toEqual([0, 1]); // 兩端不變：還是能全推、能收到底
  });

  it('油門上限照舊；「恢復線性」就是預設曲線', () => {
    const limited = { ...DEFAULT_THROTTLE, limitType: 'scale' as const, limitPercent: 80 };
    expect(hoverAtCentre(limited, DEFAULT_DRONE)).toMatchObject({ limitType: 'scale', limitPercent: 80 });
    const lin = linearThrottle(hoverAtCentre(DEFAULT_THROTTLE, DEFAULT_DRONE));
    for (const x of [0, 0.2, 0.5, 0.8, 1]) expect(throttleCurve(x, lin)).toBeCloseTo(throttleCurve(x, DEFAULT_THROTTLE), 6);
  });
});

describe('CREAFLY：示範是照哪組設定調的', () => {
  it('Betaflight 預設＋線性油門：是；其他起點或「搖桿中間＝懸停」：不是（介面會提醒練招式先切回預設）', () => {
    expect(demoTuned({ rates: BETAFLIGHT_DEFAULT, throttle: DEFAULT_THROTTLE })).toBe(true);
    expect(demoTuned({ rates: applyRatePreset(BETAFLIGHT_DEFAULT, 'default', '自取名字'), throttle: DEFAULT_THROTTLE })).toBe(true);
    for (const id of RATE_PRESET_IDS.filter((x) => x !== 'default')) expect(demoTuned({ rates: applyRatePreset(BETAFLIGHT_DEFAULT, id, id), throttle: DEFAULT_THROTTLE })).toBe(false);
    expect(demoTuned({ rates: BETAFLIGHT_DEFAULT, throttle: hoverAtCentre(DEFAULT_THROTTLE, DEFAULT_DRONE) })).toBe(false);
    expect(demoTuned({ rates: BETAFLIGHT_DEFAULT, throttle: { ...DEFAULT_THROTTLE, limitType: 'scale', limitPercent: 80 } })).toBe(false);
  });

  it.each(FLYABLE.map((s) => [s.id, s] as const))('預設起點下 %s 的示範照樣通過', (_id, skill) => {
    const fc = { rates: applyRatePreset(BETAFLIGHT_DEFAULT, 'default', 'Betaflight 預設'), throttle: linearThrottle(hoverAtCentre(DEFAULT_THROTTLE, DEFAULT_DRONE)) };
    const run = skill.configure({ drone: DEFAULT_DRONE, arena: ARENAS.grass, fc, side: (skill.sides?.[0] ?? 'right') as Side });
    expect(run.judge(run.demo(null).samples).success).toBe(true);
  });
});
