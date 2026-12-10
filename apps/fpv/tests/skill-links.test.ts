import { describe, expect, it } from 'vitest';
import { setLang } from '../src/i18n/i18n';
import { FLYABLE } from '../src/skills/catalog';
import { filterLinks, linksText, skillLinks, wildcardMatch } from '../src/ui/skill-links';

const BASE = 'https://adisonstudio.github.io/fpv-trainer/';

describe('link list', () => {
  it('has the correct demo and every mistake of every flyable skill', () => {
    setLang('zh-TW');
    const links = skillLinks(BASE, 'zh-TW', { speed: 0.5, start: true });
    for (const s of FLYABLE) expect(links.filter((l) => l.skill === s.id)).toHaveLength(1 + s.mistakes().length);
  });

  it('builds the link the way it is shared', () => {
    setLang('zh-TW');
    const hover = skillLinks(BASE, 'zh-TW', { speed: 0.5, start: true }).find((l) => l.url.includes('mistake=oscillation'))!;
    expect(hover.url).toBe(`${BASE}?skill=hover&lang=zh-TW&mode=demo&mistake=oscillation&speed=0.5&start=1`);
    expect(hover.label).toBe('懸停定點: 過度修正造成上下震盪');
    const plain = skillLinks(BASE, 'en', { speed: 1, start: false })[0]!;
    expect(plain.url).toBe(`${BASE}?skill=hover&lang=en&mode=demo`);
  });

  it('as text: grouped by level, one "name url" per line', () => {
    setLang('zh-TW');
    const text = linksText(skillLinks(BASE, 'zh-TW', { speed: 1, start: true }));
    expect(text.startsWith('# 1 基本功\n懸停定點: 正確動作 https://')).toBe(true);
    expect(text).toContain('\n\n# 2 基本招式\n');
  });
});

describe('link filter', () => {
  it('* is any run of characters (also none), ? one character; case-insensitive, anywhere in the text', () => {
    const m = wildcardMatch('a*d');
    expect(['abcd', 'abd', 'ad', 'xxABDxx'].map(m)).toEqual([true, true, true, true]);
    expect(m('abc')).toBe(false);
    expect(['abd', 'abcd'].map(wildcardMatch('a?d'))).toEqual([true, false]);
    expect(wildcardMatch('(1+1).')('x(1+1).y')).toBe(true); // other characters as typed
    expect(wildcardMatch('  ')('anything')).toBe(true);
  });

  it('keeps the links whose name or skill id match', () => {
    setLang('zh-TW');
    const links = skillLinks(BASE, 'zh-TW', { speed: 1, start: false });
    const hover = filterLinks(links, 'hov*r');
    expect(hover.length).toBeGreaterThan(0);
    expect(hover.every((l) => l.skill === 'hover')).toBe(true);
    expect(filterLinks(links, '震盪').every((l) => l.label.includes('震盪'))).toBe(true);
    expect(filterLinks(links, 'demo')).toHaveLength(0); // the url is not searched
    expect(filterLinks(links, '')).toHaveLength(links.length);
  });
});

