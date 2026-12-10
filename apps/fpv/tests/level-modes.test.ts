import { describe, expect, it } from 'vitest';
import { DEFAULT_DRONE } from '../src/config/drone';
import { hoverStick } from '../src/fc/command';
import { ANGLE_LIMIT_DEG, attitudeDeg } from '../src/fc/level';
import type { ControlFrame } from '../src/input/types';
import { fromAxisAngle, tiltDeg } from '../src/math/quat';
import { DEG, vec3 } from '../src/math/vec3';
import { ARENAS } from '../src/physics/arena';
import { airborneAt } from '../src/physics/state';
import { FlightSim } from '../src/sim/flight-sim';
import { InputTimeline } from '../src/sim/input-timeline';
import { CONFIG, FC } from './helpers';

const HOVER = hoverStick(FC, DEFAULT_DRONE);
type Seg = [ms: number, sticks: Partial<ControlFrame>];

/** Flies segments from 20 m up (released at once); returns every sample. */
function fly(mode: ControlFrame['mode'], segs: Seg[], start = airborneAt(vec3(0, 20, 0))) {
  const tl = new InputTimeline();
  let t = 0;
  for (const [ms, sticks] of segs) for (const end = t + ms; t < end; t += 4) tl.push({ t, roll: 0, pitch: 0, yaw: 0, throttle: HOVER, arm: true, mode, ...sticks });
  const sim = new FlightSim({ ...CONFIG, arena: ARENAS.grass });
  sim.reset(sim.settings, start);
  const out = [];
  for (let x = 0; x < t; x += 10) {
    sim.advanceTo(x, tl);
    out.push(sim.latest);
  }
  return out;
}

describe('attitude readout', () => {
  it('reads roll right and nose down as positive', () => {
    expect(attitudeDeg(fromAxisAngle(vec3(0, 0, 1), -30 * DEG)).roll).toBeCloseTo(30); // right side down
    expect(attitudeDeg(fromAxisAngle(vec3(1, 0, 0), -20 * DEG)).pitch).toBeCloseTo(20); // nose down
  });
});

describe('Angle mode', () => {
  it('the stick sets the tilt: half right roll holds about 30°, then levels when released', () => {
    const run = fly('angle', [[1500, { roll: 0.5 }], [1500, {}]]);
    expect(attitudeDeg(run[140]!.state.q).roll).toBeCloseTo(0.5 * ANGLE_LIMIT_DEG, 0);
    expect(tiltDeg(run.at(-1)!.state.q)).toBeLessThan(1);
  });

  it('full back stick cannot flip: tilt never passes the angle limit', () => {
    const run = fly('angle', [[2000, { pitch: -1, throttle: 0.5 }]]);
    expect(Math.max(...run.map((s) => tiltDeg(s.state.q)))).toBeLessThan(ANGLE_LIMIT_DEG + 2);
    expect(Math.abs(run.at(-1)!.rotation.pitch)).toBeLessThan(ANGLE_LIMIT_DEG + 2);
  });
});

describe('Horizon mode', () => {
  it('centred sticks level the craft from a 40° tilt', () => {
    const tilted = airborneAt(vec3(0, 20, 0), fromAxisAngle(vec3(1, 0, 0), 40 * DEG));
    expect(tiltDeg(fly('horizon', [[1000, {}]], tilted).at(-1)!.state.q)).toBeLessThan(1);
  });

  it('full stick still flips (acro-like), then levels by itself', () => {
    const run = fly('horizon', [[560, { pitch: -1, throttle: 0.15 }], [1500, {}]]);
    expect(Math.abs(run.at(-1)!.rotation.pitch)).toBeGreaterThan(330);
    expect(tiltDeg(run.at(-1)!.state.q)).toBeLessThan(2);
  });

  it('Acro does not self-level (unchanged behaviour)', () => {
    const tilted = airborneAt(vec3(0, 20, 0), fromAxisAngle(vec3(1, 0, 0), 40 * DEG));
    expect(tiltDeg(fly('acro', [[1000, {}]], tilted).at(-1)!.state.q)).toBeCloseTo(40, 0);
  });
});
