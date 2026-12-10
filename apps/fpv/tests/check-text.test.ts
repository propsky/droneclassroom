import { describe, expect, it } from 'vitest';
import { atMost, passFail } from '../src/drills/geometry';
import { checkText } from '../src/drills/text';
import { setLang } from '../src/i18n/i18n';

describe('check text', () => {
  it('a yes/no check shows only ✓ or ✗; a measured one shows value and target', () => {
    setLang('zh-TW');
    expect(checkText(passFail('exitStable', true))).toBe('穩定出場 ✓');
    expect(checkText(passFail('exitStable', false))).toBe('穩定出場 ✗');
    expect(checkText(atMost('maxLoss', 1.5, 2, 'm'))).toBe('最大掉高 1.50 m（< 2 m）✓');
  });
});
