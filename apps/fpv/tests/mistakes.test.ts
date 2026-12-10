import { NO_WIND } from '../src/physics/wind';
import { describe, expect, it } from 'vitest';
import { Session } from '../src/training/session';
import { DEFAULT_DRONE } from '../src/config/drone';
import { BACKFLIP } from '../src/maneuvers/backflip';
import { generateDemo } from '../src/maneuvers/demo';
import { evaluate } from '../src/maneuvers/evaluate';
import { ARENAS } from '../src/physics/arena';
import { NEUTRAL } from '../src/sim/input-timeline';
import { CONFIG, FC } from './helpers';
import { skillById } from '../src/skills/catalog';

const fly = (id: string | null) => {
  const m = BACKFLIP.mistakes!.find((x) => x.id === id);
  const run = generateDemo(BACKFLIP, { ...BACKFLIP.demo, ...m?.demo }, CONFIG);
  return { run, e: evaluate(BACKFLIP, run.samples, true, DEFAULT_DRONE, ARENAS.grass) };
};
const fallSpeed = (r: ReturnType<typeof fly>) => -Math.min(...r.run.samples.map((s) => s.state.vel.y));

describe('Backflip mistakes, flown by the same scripted pilot', () => {
  const ok = fly(null);

  it('the correct demo is clean', () => {
    expect(ok.e.status).toBe('complete');
    expect(ok.e.flags).toEqual([]);
  });

  it('throttle held after the punch: falls about twice as fast when upright, so it needs a harder brake', () => {
    const bad = fly('throttle-held');
    expect(fallSpeed(bad)).toBeGreaterThan(1.8 * fallSpeed(ok));
  });

  it('late release over-rotates and is flagged', () => {
    expect(fly('late-release').e.flags).toContain('late-release');
  });

  it('late brake loses clearly more height', () => {
    expect(fly('late-brake').e.metrics.maxLoss).toBeGreaterThan(ok.e.metrics.maxLoss + 0.2);
  });

  it('demo mode plays the mistake, keeps the correct demo as the stick overlay and reference, and logs it', () => {
    const s = new Session({ drone: DEFAULT_DRONE, arena: ARENAS.grass, fc: FC, skill: skillById('backflip'), mode: 'demo', segment: 'prep', speed: 1, startAltitude: 10, punchThrottle: null, wind: NO_WIND, mistake: 'throttle-held', side: null });
    expect(s.mistake?.id).toBe('throttle-held');
    let maxGap = 0;
    for (let i = 0; i < 300; i++) {
      s.advance(1000 / 60, { ...NEUTRAL }, false);
      const ref = s.demoFrame(s.latest.t);
      if (ref) maxGap = Math.max(maxGap, s.latest.input.throttle - ref.throttle);
    }
    expect(maxGap).toBeGreaterThan(0.3); // flip: 0.6 played vs 0.12 shown as the correct stick
    expect(s.reference(s.latest.t)?.length).toBeGreaterThan(100);
    expect(s.log.last?.mistake).toBe('throttle-held');
    expect(s.log.last?.label).toContain('✗');
    s.configure({ mistake: 'late-brake' }); // switching version: paused before ▶
    expect(s.latest.input.throttle).toBeLessThan(0.5); // the new demo's first input, not the last one of the old run
    expect(s.demoFrame(s.latest.t)).not.toBeNull(); // the correct sticks show before ▶ too
    s.configure({ mode: 'practice' });
    expect(s.mistake).toBeNull(); // mistakes are demo-only
  });
});
