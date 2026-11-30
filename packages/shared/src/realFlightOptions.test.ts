import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REAL_OPTIONS,
  isRealOptions,
  mergeRealOptions,
  normalizeRealOptions,
} from './realFlightOptions';

describe('真實物理細項開關', () => {
  it('補齊缺欄、丟掉不認得的值', () => {
    expect(normalizeRealOptions(null)).toEqual(DEFAULT_REAL_OPTIONS);
    expect(normalizeRealOptions({ altHold: true, wind: 'hurricane', crash: 'yes' })).toEqual({
      ...DEFAULT_REAL_OPTIONS,
      altHold: true,
    });
  });

  it('關卡強制的項目蓋過學生的設定', () => {
    const user = { ...DEFAULT_REAL_OPTIONS, altHold: false, wind: 'strong' as const };
    expect(mergeRealOptions(user, { altHold: true, wind: 'level' })).toEqual({ ...user, altHold: true, wind: 'level' });
    expect(mergeRealOptions(user, null)).toBe(user);
  });

  it('錄製格式：五個欄位都要對', () => {
    expect(isRealOptions(DEFAULT_REAL_OPTIONS)).toBe(true);
    expect(isRealOptions({ ...DEFAULT_REAL_OPTIONS, wind: 'x' })).toBe(false);
    const { crash: _c, ...missing } = DEFAULT_REAL_OPTIONS;
    expect(isRealOptions(missing)).toBe(false);
  });
});

import { LevelPhysicsFields, normalizeActivityPolicy } from './realFlightOptions';
import type { LevelDef } from './levels';

describe('老師的活動物理設定', () => {
  it('丟掉這個活動用不到的細項與「依關卡」的風；什麼都沒鎖回 null', () => {
    expect(
      normalizeActivityPolicy('soccer', {
        physics: 'real',
        options: { altHold: true, propWash: false, wind: 'strong', crash: true },
        soccerFeel: 'pro',
      }),
    ).toEqual({ physics: 'real', options: { propWash: false }, soccerFeel: 'pro' });
    expect(normalizeActivityPolicy('arena', { options: { wind: 'level' }, soccerFeel: 'pro' })).toBeNull();
    expect(normalizeActivityPolicy('arena', { physics: 'turbo' })).toBeNull();
    expect(normalizeActivityPolicy('arena', null)).toBeNull();
  });
});

describe('關卡編輯器的物理欄位', () => {
  it('表單 ↔ 關卡：學生自選不寫欄位，舊關卡讀寫後不變', () => {
    const old: LevelDef = { id: '9-1', name: '舊關' };
    expect(LevelPhysicsFields.write(old, LevelPhysicsFields.read(old))).toEqual(old);
  });

  it('固定的細項、風與鎖風寫進關卡；數字夾在範圍內', () => {
    const form = {
      ...LevelPhysicsFields.read({}),
      physics: 'real' as const,
      altHold: 'on' as const,
      crash: 'off' as const,
      windOn: true,
      windFrom: 405,
      windSpeed: 99,
      windGust: 0,
      windLock: true,
    };
    const lvl = LevelPhysicsFields.write<LevelDef>({ id: 'x', name: 'x' }, form);
    expect(lvl).toEqual({
      id: 'x',
      name: 'x',
      physics: 'real',
      realOptions: { altHold: true, crash: false, wind: 'level' },
      wind: { fromDeg: 45, speed: 8 },
    });
    expect(LevelPhysicsFields.read(lvl)).toMatchObject({ physics: 'real', altHold: 'on', crash: 'off', windOn: true, windLock: true, windFrom: 45 });
    // 關掉風：wind 與鎖風一起拿掉
    const noWind = LevelPhysicsFields.write(lvl, { ...LevelPhysicsFields.read(lvl), windOn: false });
    expect(noWind.wind).toBeUndefined();
    expect(noWind.realOptions).toEqual({ altHold: true, crash: false });
  });
});
