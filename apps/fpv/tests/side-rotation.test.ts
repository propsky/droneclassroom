import { describe, expect, it } from 'vitest';
import { nextSide, sideAfter, sidesStatus } from '../src/training/side-rotation';
import type { Attempt } from '../src/training/attempt-types';
import type { SkillProgress } from '../src/training/progress';

const LR = ['left', 'right'];
const rates = (r: Record<string, number>) => (side: string) => r[side] ?? 0;

describe('next side in practice', () => {
  it('fixed stays; alternate takes turns (also with three sides)', () => {
    expect(nextSide(LR, 'left', 'fixed', 5, rates({}))).toBe('left');
    expect(nextSide(LR, 'left', 'alternate', 1, rates({}))).toBe('right');
    expect(nextSide(LR, 'right', 'alternate', 1, rates({}))).toBe('left');
    expect(nextSide(['left', 'right', 'eight'], 'eight', 'alternate', 1, rates({}))).toBe('left');
  });

  it('weak: goes to the weak side, flies it twice, then the other side once', () => {
    const r = rates({ left: 1, right: 0.4 });
    expect(nextSide(LR, 'left', 'weak', 3, r)).toBe('right');
    expect(nextSide(LR, 'right', 'weak', 1, r)).toBe('right');
    expect(nextSide(LR, 'right', 'weak', 2, r)).toBe('left');
  });

  it('weak with no clear weak side alternates', () => {
    expect(nextSide(LR, 'left', 'weak', 1, rates({ left: 0.6, right: 0.6 }))).toBe('right');
  });
});

describe('a skill with sides passes only when every side has', () => {
  const p = (recent: boolean[], passed: boolean): SkillProgress => ({ recent, passed });
  const store = (data: Record<string, SkillProgress>) => ({ get: (k: string) => data[k] ?? null });

  it('one side passed is not enough; the other is the weak side', () => {
    const s = sidesStatus(store({ 'orbit/left/acro': p([true, true, true], true), 'orbit/right/acro': p([true, false], false) }), 'orbit', LR, 'acro');
    expect(s.passed).toBe(false);
    expect(s.weak).toBe('right');
  });

  it('both passed; an untried side is the weak one', () => {
    const both = store({ 'orbit/left/acro': p([true, true, true], true), 'orbit/right/acro': p([true, true, true], true) });
    expect(sidesStatus(both, 'orbit', LR, 'acro')).toMatchObject({ passed: true, weak: null });
    expect(sidesStatus(store({ 'orbit/left/acro': p([true], false) }), 'orbit', LR, 'acro').weak).toBe('right');
  });
});

describe('switching sides after a practice attempt', () => {
  const orbit = { id: 'orbit', sides: LR };
  const a = (side: string, over: Partial<Attempt> = {}): Attempt => ({
    mode: 'practice', skill: { id: 'orbit', side }, result: { done: true, success: true, phase: null, checks: [], flags: [], insights: [], step: null }, ...over,
  } as unknown as Attempt);

  it('alternate: a finished attempt hands over to the other side', () => {
    expect(sideAfter([a('left')], orbit, 'left', 'alternate', rates({}))).toBe('right');
  });

  it('weak: counts the run on the current side', () => {
    const r = rates({ left: 0.2, right: 1 });
    expect(sideAfter([a('right'), a('left')], orbit, 'left', 'weak', r)).toBe('left');
    expect(sideAfter([a('left'), a('left')], orbit, 'left', 'weak', r)).toBe('right');
  });

  it('does not switch after an unfinished run, a demo, another skill, or with no sides', () => {
    const open = a('left', { result: { done: false } as Attempt['result'] });
    expect(sideAfter([open], orbit, 'left', 'alternate', rates({}))).toBeNull();
    expect(sideAfter([a('left', { mode: 'demo' })], orbit, 'left', 'alternate', rates({}))).toBeNull();
    expect(sideAfter([a('left', { skill: { id: 'roll', side: 'left' } })], orbit, 'left', 'alternate', rates({}))).toBeNull();
    expect(sideAfter([a('left')], { id: 'orbit', sides: null }, 'left', 'alternate', rates({}))).toBeNull();
  });
});

