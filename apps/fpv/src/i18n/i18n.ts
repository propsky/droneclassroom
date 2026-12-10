import { EN_CORE } from './en-core';
import { EN_UI } from './en-ui';
import { JA_CORE } from './ja-core';
import { JA_UI } from './ja-ui';
import { UK_CORE } from './uk-core';
import { UK_UI } from './uk-ui';
import { ZH_CORE } from './zh-core';
import { ZH_UI } from './zh-ui';
import { EN_SKILLS } from './en-skills';
import { JA_SKILLS } from './ja-skills';
import { UK_SKILLS } from './uk-skills';
import { ZH_SKILLS } from './zh-skills';

export const LANGS = ['zh-TW', 'en', 'ja', 'uk'] as const;
export type Lang = (typeof LANGS)[number];
/** Each language names itself, so the picker is readable whatever is selected. */
export const LANG_NAME: Record<Lang, string> = { 'zh-TW': '繁體中文', en: 'English', ja: '日本語', uk: 'Українська' };

export type CoreKey = keyof typeof ZH_CORE;
export type UiKey = keyof typeof ZH_UI;
export type SkillKey = keyof typeof ZH_SKILLS;
export type Key = CoreKey | UiKey | SkillKey;
/** Other languages must provide every key: a missing translation is a type error. */
export type CoreTable = Record<CoreKey, string>;
export type UiTable = Record<UiKey, string>;
export type SkillTable = Record<SkillKey, string>;

const TABLES: Record<Lang, Record<Key, string>> = {
  'zh-TW': { ...ZH_CORE, ...ZH_UI, ...ZH_SKILLS },
  en: { ...EN_CORE, ...EN_UI, ...EN_SKILLS },
  ja: { ...JA_CORE, ...JA_UI, ...JA_SKILLS },
  uk: { ...UK_CORE, ...UK_UI, ...UK_SKILLS },
};

// Traditional Chinese until the app picks a language, so tests and pure modules are stable.
let current: Lang = 'zh-TW';

export const getLang = (): Lang => current;

export function setLang(lang: Lang): void {
  current = lang;
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}

/** Translated text with {name} placeholders filled in. */
export function t(key: Key, vars?: Record<string, string | number>): string {
  const text = TABLES[current][key] ?? TABLES['zh-TW'][key];
  return vars ? text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m)) : text;
}

/** For data-defined text (e.g. a new maneuver): translation if the key exists, else the data's own text. */
export function tOr(key: string, fallback: string): string {
  return key in TABLES[current] ? TABLES[current][key as Key] : fallback;
}

/** A language code as people write it (zh, zh-tw, zh-Hant-HK, ja-JP, UK, en-GB…) → a supported language, or null. */
export function matchLang(code: string | null | undefined): Lang | null {
  const tag = code?.trim().toLowerCase() ?? '';
  if (tag.startsWith('zh')) return 'zh-TW';
  if (tag.startsWith('ja')) return 'ja';
  if (tag.startsWith('uk')) return 'uk';
  if (tag.startsWith('en')) return 'en';
  return null;
}

/** ?lang= (explicit) → saved choice → browser languages → English. Codes are matched leniently. */
export function detectLang(saved: string | null, url: string | null, browser: readonly string[]): Lang {
  for (const code of [url, saved, ...browser]) {
    const lang = matchLang(code);
    if (lang) return lang;
  }
  return 'en';
}

/** Fills static markup: data-i18n (text), data-i18n-title (tooltip). */
export function applyStatic(root: ParentNode): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = t(el.dataset.i18n as Key);
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle as Key);
}
