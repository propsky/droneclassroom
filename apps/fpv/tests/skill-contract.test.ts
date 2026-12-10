import { LANGS, setLang, tOr } from '../src/i18n/i18n';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DRONE } from '../src/config/drone';
import { FLYABLE } from '../src/skills/catalog';
import { hasCourse, hasPhases, hasSegments, type Side, type SkillContext } from '../src/skills/types';
import { ARENAS } from '../src/physics/arena';
import { FC } from './helpers';

/**
 * The skill contract (docs/architecture.md §2), checked for every flyable skill and side:
 * a new skill gets these tests by being in the registry.
 */
const ctx = (side: Side): SkillContext => ({ drone: DEFAULT_DRONE, arena: ARENAS.grass, fc: FC, side });
const cases = FLYABLE.flatMap((s) => (s.sides ?? ['right' as const]).map((side) => [s.id, side, s] as const));
const mistakes = FLYABLE.flatMap((s) => s.mistakes().map((m) => [s.id, m.id, m.fails, s] as const));
const far = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe('skill contract', () => {
  it.each(cases)('%s (%s): the correct demo passes, from the start, and judging is deterministic', (_id, side, skill) => {
    const run = skill.configure(ctx(side));
    const demo = run.demo(null);
    expect(far(demo.samples[0]!.state.pos, run.start.state.pos)).toBeLessThan(0.5); // the demo flies from the run's start
    const r = run.judge(demo.samples);
    expect(r.checks.filter((c) => !c.ok).map((c) => `${c.id}=${c.value.toFixed(2)} (${c.target})`)).toEqual([]);
    expect(r.done && r.success).toBe(true);
    expect(run.judge(demo.samples)).toEqual(r);
    expect(run.start.held).toBe(true);
    expect(run.start.releaseThrottle).toBeGreaterThan(0);
    expect(skill.name().length).toBeGreaterThan(0);
  });

  it.each(mistakes)('%s mistake "%s" (fails: %s) is shown: it fails, or at least flies differently', (_id, mistake, fails, skill) => {
    const side: Side = mistake === 'uneven' ? 'eight' : skill.sides?.[0] ?? 'right';
    const run = skill.configure(ctx(side));
    const wrong = run.demo(mistake);
    if (fails) expect(run.judge(wrong.samples).success).toBe(false);
    else {
      const right = run.demo(null);
      const n = Math.min(right.samples.length, wrong.samples.length);
      const gap = Math.max(...Array.from({ length: n }, (_, i) => far(right.samples[i]!.state.pos, wrong.samples[i]!.state.pos)));
      expect(gap).toBeGreaterThan(0.3);
    }
  });

  it('roll and yaw tricks go either way: the left demo turns the other way round', () => {
    for (const id of ['roll', 'double-roll', 'half-yaw', 'yaw-spin']) {
      const skill = FLYABLE.find((s) => s.id === id)!;
      expect(skill.sides).toEqual(['right', 'left']);
      const axis = id.includes('yaw') ? 'yaw' : 'roll';
      const turn = (side: Side) => { const d = skill.configure(ctx(side)).demo(null).samples; return d[d.length - 1]!.rotation[axis] - d[0]!.rotation[axis]; };
      expect(Math.sign(turn('left')), id).toBe(-Math.sign(turn('right')));
      expect(skill.configure(ctx('left')).judge(skill.configure(ctx('right')).demo(null).samples).success, `${id}: the right-hand flight does not pass as left`).toBe(false);
    }
  }, 30_000); // every demo once: slow on CI machines

  it('phase hints name the throttle and the axis, each with text, and the axis is the one the trick turns about', () => {
    for (const s of FLYABLE.filter((x) => x.level >= 2 && x.kind !== 'path')) {
      const run = s.configure(ctx(s.sides?.[0] ?? 'right'));
      if (!hasPhases(run)) continue;
      for (const p of run.phases) expect(p.throttle.length * p.stick.length, `${s.id} ${p.id}`).toBeGreaterThan(0);
      expect(run.phases[0]!.axis).toBe(s.id.includes('yaw') ? 'yaw' : s.id.includes('roll') ? 'roll' : 'pitch');
    }
  }, 30_000); // every demo once: slow on CI machines

  it('tricks (Level 2 and up, except path skills) score each check as part of the execution or the exit', () => {
    for (const s of FLYABLE.filter((x) => x.level >= 2 && x.kind !== 'path')) {
      const run = s.configure(ctx(s.sides?.[0] ?? 'right'));
      for (const c of run.judge(run.demo(null).samples).checks) expect(c.group, `${s.id} ${c.id}`).toMatch(/^(entry|execution|exit)$/);
    }
  }, 30_000); // every demo once: slow on CI machines

  it('every check a skill reports has a name in every language', () => {
    const ids = new Set(FLYABLE.flatMap((s) => { // judge each demo once, then look the names up per language
      const run = s.configure(ctx(s.sides?.[0] ?? 'right'));
      return run.judge(run.demo(null).samples).checks.map((c) => c.id);
    }));
    for (const lang of LANGS) {
      setLang(lang);
      for (const id of ids) expect(tOr(`drill.check.${id}`, ''), `${lang} check ${id}`).not.toBe('');
    }
    setLang('zh-TW');
  }, 30_000);

  it('capabilities fit together: drills have a course; segments need phases; every skill offers practice', () => {
    for (const s of FLYABLE) {
      const run = s.configure(ctx(s.sides?.[0] ?? 'right'));
      if (s.level === 1) expect(hasCourse(run) && !hasPhases(run)).toBe(true);
      if (hasSegments(run)) expect(hasPhases(run) && s.modes.includes('segment')).toBe(true);
      expect(s.modes).toContain('practice');
      if (hasSegments(run)) {
        const seg = run.segmentStart('rotate');
        expect(seg.demoOffset).toBeGreaterThan(0);
        expect(seg.held).toBe(true);
      }
    }
  });
});
