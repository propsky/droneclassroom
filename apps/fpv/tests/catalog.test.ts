import { afterEach, describe, expect, it } from 'vitest';
import { LANGS, setLang, tOr } from '../src/i18n/i18n';
import { FLYABLE, LEVELS, SKILLS, skillById, skillsOf } from '../src/skills/catalog';

afterEach(() => setLang('zh-TW'));
const MISSING = '\u0000missing';

describe('skill catalogue', () => {
  it('has unique ids, every level filled, and every flyable maneuver listed once', () => {
    expect(new Set(SKILLS.map((s) => s.id)).size).toBe(SKILLS.length);
    for (const level of LEVELS) expect(skillsOf(level).length).toBeGreaterThan(0);
    expect(FLYABLE.map((s) => s.id)).toEqual(['hover', 'altitude', 'line', 'speed', 'sideways', 'reverse', 'turns', 'circle', 'landing', 'half-roll', 'roll', 'double-roll', 'backflip', 'frontflip', 'double-backflip', 'half-yaw', 'yaw-spin', 'barrel-roll', 'dive', 'reverse-dive', 'stall', 'flare', 'tornado-dive', 'look-back', 'flippy-floppy', 'cali-slide', 'split-s', 'reverse-split-s', 'immelmann', 'power-loop', 'orbit', 'knife-edge', 'butter-knife', 'tic-toc', 'rewind', 'throw-back', 'reverse-power-loop', 'sideways-power-loop', 'corkscrew', 'wacky-roll', 'sideways-rewind', 'shove-it',
      'inverted-yaw-spin', 'juicy-flick', 'matty-flip', 'double-flip-matty', 'roll-matty', 'rodeo-flip', 'hurricane-flip', 'makita-flip', 'laser-flip', 'vanny-roll', 'sick-flip', 'knife-edge-roll', 'tidwell-flip', 'knife-edge-back-flip',
      'trippy-spin', 'trippy-spin-direction-change', 'trippy-spin-front-flip', 'trippy-spin-back-flip', 'rubik-s-cube', 'inverted-yaw-spin-tic-toc', 'double-flip-inverted-yaw-spin']);
    expect(skillById('backflip')?.level).toBe(2);
    expect(skillsOf(1).map((s) => s.id)).toEqual(['hover', 'altitude', 'line', 'speed', 'sideways', 'reverse', 'turns', 'circle', 'landing']);
  });

  it.each(LANGS)('every planned Level 1 drill has its name, description, success line and versions in %s', (lang) => {
    setLang(lang);
    for (const s of SKILLS.filter((x) => x.planned)) {
      for (const key of ['name', 'desc', 'success', ...s.planned!.mistakes.map((m) => `mistake.${m}`)]) {
        expect(tOr(`skill.${s.id}.${key}`, MISSING), `${lang} skill.${s.id}.${key}`).not.toBe(MISSING);
      }
    }
  });
});

describe('flyable skills in every language', () => {
  it.each(LANGS)('%s: every flyable skill has a name, a description, and named mistakes', (lang) => {
    setLang(lang);
    for (const s of FLYABLE) {
      expect(s.name().length, s.id).toBeGreaterThan(0);
      expect(s.description().length, `${lang} ${s.id} description`).toBeGreaterThan(0);
      for (const m of s.mistakes()) expect(m.name, `${lang} ${s.id} mistake ${m.id}`).not.toBe(m.id);
    }
  });
});
