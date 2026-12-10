import { t } from '../i18n/i18n';
import { SKILLS } from '../skills/catalog';
import type { Level } from '../skills/types';

/**
 * A link to every flyable skill's demo — the correct move and each mistake version — built from the
 * catalogue, so new skills and mistakes appear on their own. `speed` and `start` become ?speed= and
 * ?start=1 (play at once, no ▶).
 */
export interface SkillLink { level: Level; skill: string; label: string; url: string }
export interface LinkOptions { speed: number; start: boolean }

export function skillLinks(base: string, lang: string, o: LinkOptions): SkillLink[] {
  const url = (skill: string, mistake: string | null) => {
    const p = new URLSearchParams({ skill, lang, mode: 'demo' });
    if (mistake) p.set('mistake', mistake);
    if (o.speed !== 1) p.set('speed', String(o.speed));
    if (o.start) p.set('start', '1');
    return `${base}?${p}`;
  };
  return SKILLS.flatMap(({ skill, level }) => (skill ? [
    { level, skill: skill.id, label: `${skill.name()}: ${t('mistake.correct')}`, url: url(skill.id, null) },
    ...skill.mistakes().map((m) => ({ level, skill: skill.id, label: `${skill.name()}: ${m.name}`, url: url(skill.id, m.id) })),
  ] : []));
}

/** The list as plain text, one "name: url" per line, grouped by level. */
export function linksText(links: readonly SkillLink[]): string {
  const levels = [...new Set(links.map((l) => l.level))];
  return levels.map((level) => [`# ${level} ${t(`skill.level.${level}`)}`, ...links.filter((l) => l.level === level).map((l) => `${l.label} ${l.url}`)].join('\n')).join('\n\n');
}

/**
 * A wildcard filter: `*` = any run of characters (also none), `?` = one character, anything else as
 * typed, case-insensitive, matching anywhere in the text. Empty = everything.
 */
export function wildcardMatch(pattern: string): (text: string) => boolean {
  const p = pattern.trim();
  if (!p) return () => true;
  const source = [...p].map((ch) => (ch === '*' ? '.*' : ch === '?' ? '.' : ch.replace(/[.+^${}()|[\]\\]/g, '\\$&'))).join('');
  const re = new RegExp(source, 'iu');
  return (text) => re.test(text);
}

/** The links whose name or skill id match the filter (not the url: every url holds lang= and mode=). */
export const filterLinks = (links: readonly SkillLink[], pattern: string): SkillLink[] => {
  const match = wildcardMatch(pattern);
  return links.filter((l) => match(l.label) || match(l.skill));
};

