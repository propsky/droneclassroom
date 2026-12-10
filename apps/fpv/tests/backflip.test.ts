import { describe, expect, it } from 'vitest';
import { ghostSamples } from '../src/analysis/ghosts';
import { DEFAULT_DRONE } from '../src/config/drone';
import { hoverStick } from '../src/fc/command';
import { tiltDeg } from '../src/math/quat';
import { BACKFLIP } from '../src/maneuvers/backflip';
import { generateDemo } from '../src/maneuvers/demo';
import { evaluate } from '../src/maneuvers/evaluate';
import { ARENAS } from '../src/physics/arena';
import { CONFIG, completes, edit, FC, replay } from './helpers';

const HOVER = hoverStick(FC, DEFAULT_DRONE);
const demo = generateDemo(BACKFLIP, BACKFLIP.demo, CONFIG);
const judge = (samples = demo.samples) => evaluate(BACKFLIP, samples, completes(samples, HOVER), DEFAULT_DRONE, ARENAS.grass);
const metrics = judge().metrics;
const flipFrom = demo.inputs.find((f) => f.pitch === -1)!.t;
const releaseT = demo.inputs.find((f) => f.t > flipFrom && f.pitch !== -1)!.t;

describe('demo backflip (standard record)', () => {
  it('replaying the demo input reproduces the demo exactly', () => {
    expect(replay(demo.inputs)).toEqual(demo.samples);
  });

  it('is a clean backflip: complete, no flags', () => {
    const e = judge();
    expect(e.status).toBe('complete');
    expect(e.flags).toEqual([]);
    expect(e.passed).toBe(true);
  });

  it('gives fixed metric values for the standard record', () => {
    expect(judge().metrics).toEqual(metrics); // same samples → same numbers
    expect(metrics.totalRotationDeg).toBeCloseTo(360, 0);
    expect(metrics.rotationTimeMs).toBeGreaterThan(450);
    expect(metrics.rotationTimeMs).toBeLessThan(700);
    expect(metrics.releaseAngleDeg).toBeGreaterThan(330);
    expect(metrics.releaseAngleDeg).toBeLessThan(350);
    expect(metrics.maxLoss).toBeLessThan(0.5);
    expect(metrics.groundClearance).toBeCloseTo(metrics.minAlt - 0.11);
    expect(metrics.recoveryTimeMs).toBeLessThan(BACKFLIP.thresholds.recoveryMs);
  });

  it('ghosts every 45° from 0 to 360, posed exactly as recorded', () => {
    const ghosts = ghostSamples(demo.samples, 45, BACKFLIP.startRateDps, -1);
    expect(ghosts.map((g) => g.angle)).toEqual([0, 45, 90, 135, 180, 225, 270, 315, 360]);
    for (const g of ghosts) expect(demo.samples).toContain(g.sample);
    expect(tiltDeg(ghosts[4]!.sample.state.q)).toBeGreaterThan(165); // upside down at 180°
  });
});

describe('evaluation flags', () => {
  it('late release: holding the stick past 360° is flagged', () => {
    const late = generateDemo(BACKFLIP, { ...BACKFLIP.demo, releaseDeg: 390 }, CONFIG);
    expect(judge(late.samples).flags).toContain('late-release');
    expect(judge(late.samples).metrics.releaseAngleDeg).toBeGreaterThan(380);
  });

  it('rolling during the flip is flagged as off-axis', () => {
    const rolled = replay(edit(demo.inputs, flipFrom, releaseT, { roll: 0.25 }));
    const e = judge(rolled);
    expect(e.flags).toContain('off-axis');
    expect(e.metrics.offAxisDeg.roll).toBeGreaterThan(BACKFLIP.thresholds.offAxisDeg);
  });

  it('a late throttle catch loses too much height, and the cause is low thrust', () => {
    const dropped = replay(edit(demo.inputs, releaseT, releaseT + 700, { throttle: 0.1 }));
    const e = judge(dropped);
    expect(e.flags).toContain('too-much-loss');
    expect(e.loss.main).toBe('low-thrust');
    expect(e.loss.brakeT).toBeGreaterThan(releaseT + 650);
  });

  it('throttle held while inverted is blamed on thrust pointing down', () => {
    const pushed = replay(edit(demo.inputs, flipFrom + 150, releaseT - 100, { throttle: 0.75 }));
    const e = judge(pushed);
    expect(e.loss.main).toBe('thrust-down');
    expect(e.loss.segments.some((s) => s.kind === 'thrust-down' && s.from >= flipFrom && s.to <= releaseT)).toBe(true);
  });

  it('pushing the stick forward (front flip) is the wrong direction', () => {
    const forward = replay(edit(demo.inputs, flipFrom, releaseT, { pitch: 1 }));
    expect(judge(forward).flags).toContain('wrong-direction');
  });

  it('a crash is the main status', () => {
    const cut = edit(demo.inputs, releaseT, 99999, { throttle: 0, arm: false });
    const crash = replay([...cut, { ...cut.at(-1)!, t: 6000 }]); // keep falling until it hits the ground
    expect(judge(crash).status).toBe('crashed');
  });
});
