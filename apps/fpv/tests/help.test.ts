import { describe, expect, it } from 'vitest';
import { LANGS, setLang, t, type Key } from '../src/i18n/i18n';

const LABELS = { menu: 'M', mode: 'M', version: 'V', rotation: 'R', demo: 'D', segment: 'S', practice: 'P', radioTab: 'T', calibrate: 'C', settingsTab: 'S', historyTab: 'H' };

describe('help text', () => {
  it.each(LANGS)('%s: every section names on-screen labels only through placeholders it knows', (lang) => {
    setLang(lang);
    for (const s of ['start', 'practice', 'tips', 'links']) {
      const text = t(`help.${s}.body` as Key, LABELS);
      expect(text, `${lang} ${s}`).not.toMatch(/\{\w+\}/);
      expect(text.split('\n').length).toBeGreaterThan(2);
    }
  });
});
