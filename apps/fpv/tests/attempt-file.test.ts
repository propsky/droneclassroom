import { NO_WIND } from '../src/physics/wind';
import { describe, expect, it } from 'vitest';
import { AttemptLog, type Attempt } from '../src/training/attempt-log';
import { Session } from '../src/training/session';
import { DEFAULT_DRONE } from '../src/config/drone';
import { skillById } from '../src/skills/catalog';
import { ARENAS } from '../src/physics/arena';
import { exportAttempts, parseAttempts } from '../src/training/attempt-file';
import { NEUTRAL } from '../src/sim/input-timeline';
import { FC } from './helpers';

/** A finished demo attempt, made the way the app makes them. */
function demoAttempt(): Attempt {
  const s = new Session({ drone: DEFAULT_DRONE, arena: ARENAS.dome, fc: FC, skill: skillById('backflip'), mode: 'demo', segment: 'prep', speed: 1, startAltitude: 10, punchThrottle: null, wind: NO_WIND, mistake: null, side: null });
  for (let i = 0; i < 300; i++) s.advance(1000 / 60, { ...NEUTRAL }, false);
  return s.log.last!;
}

describe('trajectory files', () => {
  it('round-trips an attempt: same judgement, arena and demo sticks; marked imported', () => {
    const a = demoAttempt();
    const log = new AttemptLog();
    log.fc = FC; // an import is judged with the current flight settings
    const [input] = parseAttempts(exportAttempts([a]));
    const b = log.add(input!, true);
    expect(b.imported).toBe(true);
    expect(b.label).toContain('[匯入]');
    expect(b.arena).toBe(ARENAS.dome);
    expect(b.recording.samples.length).toBe(a.recording.samples.length);
    expect(b.skill).toEqual(a.skill);
    expect(b.result?.success).toBe(a.result?.success);
    expect(b.result?.flags).toEqual(a.result?.flags);
    expect(b.result?.checks.map((c) => c.id)).toEqual(a.result?.checks.map((c) => c.id));
    expect(b.metrics.maxLoss).toBeCloseTo(a.metrics.maxLoss, 3);
    expect(b.demo?.inputs.length).toBe(a.demo?.inputs.length);
  });

  it('clears every attempt and keeps numbering going', () => {
    const a = demoAttempt();
    const log = new AttemptLog();
    log.fc = FC;
    const [input] = parseAttempts(exportAttempts([a]));
    log.add(input!, true);
    log.clear();
    expect(log.all).toEqual([]);
    expect(log.last).toBeNull();
    expect(log.add(input!, true).id).toBe(2); // a new attempt never reuses a cleared #id
  });

  it('keeps the mistake id of a mistake demo', () => {
    const a = demoAttempt();
    const [input] = parseAttempts(exportAttempts([{ ...a, mistake: 'late-brake' }]));
    expect(new AttemptLog().add(input!, true).label).toContain('✗');
  });

  it('exports several attempts in one file', () => {
    const a = demoAttempt();
    expect(parseAttempts(exportAttempts([a, a])).length).toBe(2);
  });

  it('rejects unusable files with a specific reason', () => {
    const good = JSON.parse(exportAttempts([demoAttempt()]));
    const variant = (change: (f: typeof good) => void) => {
      const f = structuredClone(good);
      change(f);
      return () => parseAttempts(JSON.stringify(f));
    };
    expect(() => parseAttempts('not json')).toThrow(/JSON/);
    expect(() => parseAttempts('{"format":"other"}')).toThrow(/不是 FPV 動作教練的軌跡檔/);
    expect(variant((f) => (f.version = 99))).toThrow(/版本 99/);
    expect(variant((f) => (f.attempts = []))).toThrow(/沒有紀錄/);
    expect(variant((f) => (f.attempts[0].arena = 'moon'))).toThrow(/第 1 筆.*arena moon/);
    expect(variant((f) => (f.attempts[0].recording.samples[5].state.pos.y = 'high'))).toThrow(/samples\[5\]\.state\.pos\.y/);
    expect(variant((f) => (f.attempts[0].recording.samples[3].t = -1))).toThrow(/samples\[3\]\.t/);
    expect(variant((f) => (f.attempts[0].skill = { id: 7 }))).toThrow(/第 1 筆.*skill/);
  });

  it('reads version 1 files (a full maneuver definition, or a drill choice) as version 2', () => {
    const v2 = JSON.parse(exportAttempts([demoAttempt()]));
    const { skill: _skill, ...rest } = v2.attempts[0];
    const v1 = { ...v2, version: 1, attempts: [
      { ...rest, maneuver: { id: 'backflip', start: { altitude: 8 }, demo: { punchThrottle: 0.7 } }, drill: null, completed: true },
      { ...rest, maneuver: null, drill: { id: 'turns', side: 'left' }, completed: false },
    ] };
    const [flip, drill] = parseAttempts(JSON.stringify(v1));
    expect(flip!.skill).toEqual({ id: 'backflip', side: 'right', startAltitude: 8, punchThrottle: 0.7 });
    expect(drill!.skill).toEqual({ id: 'turns', side: 'left' });
  });
});
