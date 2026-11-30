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
