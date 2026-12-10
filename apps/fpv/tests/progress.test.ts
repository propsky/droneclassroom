import { describe, expect, it } from 'vitest';
import { passes, Progress, PROGRESS_KEY } from '../src/training/progress';
import type { Attempt } from '../src/training/attempt-log';

const store = () => {
  const map = new Map<string, string>();
  return { map, s: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) } };
};
const attempt = (ok: boolean, over: Partial<Attempt> = {}): Attempt => ({
  mode: 'practice', imported: false, skill: { id: 'hover', side: 'right' },
  result: { done: true, success: ok, phase: null, checks: [], flags: [], insights: [], step: null },
  recording: { samples: [{ input: { mode: 'angle' } }], truncated: false }, ...over,
} as unknown as Attempt);

describe('pass rule', () => {
  it('3 in a row, 4 of the last 5, or 8 of the last 10', () => {
    const r = (s: string) => [...s].map((c) => c === '1');
    expect(passes(r('111'))).toBe(true);
    expect(passes(r('11'))).toBe(false);
    expect(passes(r('11011'))).toBe(true); // 4 of 5
    expect(passes(r('10101'))).toBe(false);
    expect(passes(r('1101101101'))).toBe(false); // 7 of 10, never 3 in a row
  });
});

describe('progress', () => {
  it('counts practice attempts once per skill and flight mode, keeps passing, and survives a reload', () => {
    const { map, s } = store();
    const p = new Progress(s);
    const a1 = attempt(true);
    p.track(a1);
    p.track(a1); // the same attempt again: not counted twice
    p.track(attempt(true));
    expect(p.get('hover//angle')).toEqual({ recent: [true, true], passed: false });
    p.track(attempt(true));
    expect(p.get('hover//angle')?.passed).toBe(true);
    p.track(attempt(false));
    expect(p.get('hover//angle')?.passed).toBe(true); // stays passed
    expect(new Progress(s).get('hover//angle')?.recent).toEqual([true, true, true, false]);
    expect(map.has(PROGRESS_KEY)).toBe(true);
  });

  it('ignores demos and imports; sided drills count each side; a damaged copy is set aside', () => {
    const { map, s } = store();
    const p = new Progress(s);
    expect(p.track(attempt(true, { mode: 'demo' }))).toBeNull();
    expect(p.track(attempt(true, { imported: true }))).toBeNull();
    p.track(attempt(true, { skill: { id: 'turns', side: 'left' } }));
    expect(p.get('turns/left/angle')?.recent).toEqual([true]);
    map.set(PROGRESS_KEY, '{oops');
    expect(new Progress(s).get('turns/left/angle')).toBeNull();
    expect(map.get(`${PROGRESS_KEY}.invalid`)).toBe('{oops');
  });
});

describe('progress saved before a skill had sides', () => {
  it('moves to the first side, unless that side already has its own record', () => {
    const { s, map } = store();
    map.set(PROGRESS_KEY, JSON.stringify({
      'roll//acro': { recent: [true, true, true], passed: true },
      'yaw-spin//acro': { recent: [false], passed: false }, 'yaw-spin/right/acro': { recent: [true], passed: false },
      'backflip//acro': { recent: [true], passed: false }, // no sides: stays as it is
    }));
    const p = new Progress(s);
    expect(p.get('roll/right/acro')).toEqual({ recent: [true, true, true], passed: true });
    expect(p.get('yaw-spin/right/acro')).toEqual({ recent: [true], passed: false });
    expect(p.get('backflip//acro')).toEqual({ recent: [true], passed: false });
  });
});

