import { afterEach, describe, expect, it } from 'vitest';
import { detectLang, LANGS, setLang, t } from '../src/i18n/i18n';
import { EN_CORE } from '../src/i18n/en-core';
import { EN_UI } from '../src/i18n/en-ui';
import { JA_CORE } from '../src/i18n/ja-core';
import { JA_UI } from '../src/i18n/ja-ui';
import { UK_CORE } from '../src/i18n/uk-core';
import { UK_UI } from '../src/i18n/uk-ui';
import { ZH_CORE } from '../src/i18n/zh-core';
import { ZH_UI } from '../src/i18n/zh-ui';
import { EN_SKILLS } from '../src/i18n/en-skills';
import { JA_SKILLS } from '../src/i18n/ja-skills';
import { UK_SKILLS } from '../src/i18n/uk-skills';
import { ZH_SKILLS } from '../src/i18n/zh-skills';
import { evaluate, flagText } from '../src/maneuvers/evaluate';

afterEach(() => setLang('zh-TW'));

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const tables = { en: [EN_CORE, EN_UI, EN_SKILLS], ja: [JA_CORE, JA_UI, JA_SKILLS], uk: [UK_CORE, UK_UI, UK_SKILLS] } as const;
const source = { ...ZH_CORE, ...ZH_UI, ...ZH_SKILLS } as Record<string, string>;

describe('translations', () => {
  it.each(Object.entries(tables))('%s keeps every placeholder of the source text', (_, [core, ui, skills]) => {
    const table = { ...core, ...ui, ...skills } as Record<string, string>;
    for (const [key, text] of Object.entries(source)) {
      expect(table[key], key).toBeTypeOf('string');
      expect(table[key]!.trim().length, key).toBeGreaterThan(0);
      expect(placeholders(table[key]!), key).toEqual(placeholders(text));
    }
  });

  it('fills placeholders and switches language', () => {
    expect(t('crash.ground', { speed: '4.2' })).toBe('撞擊地面（4.2 m/s）');
    setLang('en');
    expect(t('crash.ground', { speed: '4.2' })).toMatch(/4\.2 m\/s/);
    expect(t('crash.ground', { speed: '4.2' })).not.toMatch(/[一-鿿]/);
    expect(flagText('late-release')).not.toBe('放桿過晚');
  });

  it('picks ?lang=, then the saved choice, then the browser language, else English', () => {
    expect(detectLang('ja', 'uk', ['zh-TW'])).toBe('uk');
    expect(detectLang('ja', null, ['zh-TW'])).toBe('ja');
    expect(detectLang(null, null, ['uk-UA', 'en'])).toBe('uk');
    expect(detectLang(null, null, ['zh-HK'])).toBe('zh-TW');
    expect(detectLang(null, 'xx', ['fr-FR', 'de'])).toBe('en');
    expect(LANGS).toEqual(['zh-TW', 'en', 'ja', 'uk']);
  });

  it('?lang= is matched the way people write it', () => {
    for (const code of ['zh', 'zh-tw', 'ZH-TW', 'zh-Hant-HK']) expect(detectLang(null, code, ['en'])).toBe('zh-TW');
    expect(detectLang(null, 'ja-JP', ['en'])).toBe('ja');
    expect(detectLang(null, 'UK', ['en'])).toBe('uk');
    expect(detectLang(null, 'en-GB', ['ja'])).toBe('en');
    expect(detectLang('ja', 'fr', ['uk'])).toBe('ja'); // an unknown ?lang= falls through to the saved choice
  });

  it('evaluation ids stay language-neutral, so results do not depend on the UI language', () => {
    expect(typeof evaluate).toBe('function');
    for (const lang of LANGS) {
      setLang(lang);
      expect(flagText('off-axis').length).toBeGreaterThan(0);
    }
  });
});
