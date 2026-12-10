import { describe, expect, it } from 'vitest';
import { CHANGELOG } from '../src/config/changelog';
import { LANGS, setLang, t } from '../src/i18n/i18n';

describe('change log', () => {
  it('lists dated entries newest first, each with at least one item', () => {
    const dates = CHANGELOG.map((c) => c.date);
    for (const d of dates) expect(d).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect([...dates].sort().reverse()).toEqual(dates);
    expect(new Set(dates).size).toBe(dates.length);
    for (const c of CHANGELOG) expect(c.items.length).toBeGreaterThan(0);
  });

  it('has text for every item in every language', () => {
    for (const lang of LANGS) {
      setLang(lang);
      for (const k of CHANGELOG.flatMap((c) => c.items)) expect(t(k)).not.toBe(k);
    }
    setLang('zh-TW');
  });
});
