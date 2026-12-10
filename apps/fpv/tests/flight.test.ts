import type { DroneState } from '../src/physics/state';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DRONE, hoverThrottle } from '../src/config/drone';
import { LINEAR_PHASE2, pilotRates } from '../src/fc/rates';
import { DEFAULT_THROTTLE } from '../src/fc/throttle';
import type { ControlFrame } from '../src/input/types';
import { rotate, tiltDeg } from '../src/math/quat';
import { vec3 } from '../src/math/vec3';
import { ARENAS } from '../src/physics/arena';
import { FlightSim } from '../src/sim/flight-sim';
import { InputTimeline } from '../src/sim/input-timeline';

type Seg = [ms: number, sticks: Partial<ControlFrame>];
const HOVER = hoverThrottle(DEFAULT_DRONE);
const FC = { rates: LINEAR_PHASE2, throttle: DEFAULT_THROTTLE };
const PITCH_RATE = LINEAR_PHASE2.pitch.rate;

/** Scripted flight: each segment holds its sticks for `ms`. Armed unless stated. */
function script(segments: Seg[], every = 5): InputTimeline {
  const timeline = new InputTimeline();
  let t = 0;
  for (const [ms, sticks] of segments) {
    for (const end = t + ms; t < end; t += every) {
      timeline.push({ t, roll: 0, pitch: 0, yaw: 0, throttle: 0, arm: true, mode: 'acro', ...sticks });
    }
  }
  return timeline;
}

function fly(segments: Seg[], arena = ARENAS.grass, chunkMs = 1000 / 60) {
  const inputs = script(segments);
  const total = segments.reduce((s, [ms]) => s + ms, 0);
  const sim = new FlightSim({ drone: DEFAULT_DRONE, arena, fc: FC });
  for (let t = chunkMs; t < total + chunkMs; t += chunkMs) sim.advanceTo(Math.min(t, total), inputs);
  return sim.latest;
}

const climb: Seg = [600, { throttle: 0.45 }];
const START = ARENAS.grass.start; // positions below are measured from the takeoff pad

describe('flight model', () => {
  it('stays on the pad when disarmed or below hover throttle', () => {
    expect(fly([[1000, { throttle: 1, arm: false }]]).state).toMatchObject({ landed: true, pos: { y: 0.11 } });
    expect(fly([[1000, { throttle: HOVER * 0.9 }]]).state.landed).toBe(true);
  });

  it('takes off with throttle and holds altitude at hover throttle', () => {
    const s = fly([climb, [6000, { throttle: HOVER }]]).state;
    expect(s.landed).toBe(false);
    expect(s.pos.y).toBeGreaterThan(5);
    expect(Math.abs(s.vel.y)).toBeLessThan(0.5); // drag has damped the climb
  });

  it('moves forward (−Z) after pitching forward', () => {
    const s = fly([climb, [100, { throttle: 0.45, pitch: 0.5 }], [1500, { throttle: 0.45 }]]).state;
    expect(s.pos.z - START.z).toBeLessThan(-3);
    expect(Math.abs(s.pos.x - START.x)).toBeLessThan(0.1);
  });

  it('drifts right after rolling right, and yaw right turns the nose right', () => {
    expect(fly([climb, [100, { throttle: 0.45, roll: 0.5 }], [1500, { throttle: 0.45 }]]).state.pos.x - START.x).toBeGreaterThan(3);
    const s = fly([climb, [250, { throttle: HOVER, yaw: 0.9 }]]).state;
    expect(rotate(s.q, vec3(0, 0, -1)).x).toBeGreaterThan(0.5);
  });

  it('follows the linear rate target', () => {
    const sample = fly([climb, [300, { throttle: HOVER, pitch: -0.5 }]]);
    expect(sample.rateTarget.x).toBeCloseTo(PITCH_RATE * 0.5);
    expect(pilotRates(sample.state.omega).pitch).toBeCloseTo(-PITCH_RATE * 0.5, 0);
  });

  it('completes a backflip (pitch back for one turn) and ends level', () => {
    const turnMs = (360 / PITCH_RATE) * 1000; // lag at start and release cancel out
    const s = fly([climb, [turnMs, { throttle: 0.15, pitch: -1 }], [300, { throttle: HOVER }]]).state;
    expect(tiltDeg(s.q)).toBeLessThan(15);
    expect(s.crashed).toBe(false);
  });

  it('lands gently and can take off again', () => {
    const descend: Seg[] = [climb, [1000, { throttle: HOVER }], [8000, { throttle: HOVER * 0.95 }]];
    expect(fly(descend).state).toMatchObject({ landed: true, crashed: false });
    expect(fly([...descend, climb]).state.landed).toBe(false);
  });

  it('crashes when it falls hard, and stays crashed (disarming alone does not bring it back)', () => {
    const s = fly([[800, { throttle: 0.45 }], [3000, { arm: false }]]).state;
    expect(s.crashed).toBe(true);
    expect(s.crashReason).toMatch(/地面/);
    expect(s.pos.y).toBeGreaterThanOrEqual(0.11);
  });

  it('never passes through gym walls or the ceiling', () => {
    const wall = fly([climb, [100, { throttle: 0.4, pitch: 0.6 }], [20000, { throttle: 0.4 }]], ARENAS.gym).state;
    expect(wall.crashed).toBe(true);
    expect(wall.pos.z).toBeGreaterThanOrEqual(-50 + 0.11);
    expect(wall.pos.y).toBeLessThanOrEqual(15 - 0.11);
    let roof: DroneState | null = null; // 撞到天花板那一刻（之後殘骸會掉下去）
    const sim = new FlightSim({ drone: DEFAULT_DRONE, arena: ARENAS.gym, fc: FC }, (x) => { if (x.state.crashed) roof ??= x.state; });
    sim.advanceTo(4000, script([[4000, { throttle: 1 }]]));
    expect(roof).toMatchObject({ crashed: true, pos: { y: 15 - 0.11 } });
    expect(roof!.crashReason).toMatch(/天花板/);
    expect(sim.latest.state).toMatchObject({ crashed: true, landed: true, pos: { y: 0.11 } }); // 掉回地上
  });
});

describe('determinism', () => {
  it.each([30, 144])('gives the same flight at %i Hz as at 60 Hz', (hz) => {
    const segs: Seg[] = [climb, [600, { throttle: 0.2, pitch: -1, roll: 0.1 }], [800, { throttle: 0.7, yaw: 0.3 }]];
    expect(fly(segs, ARENAS.gym, 1000 / hz)).toEqual(fly(segs, ARENAS.gym, 1000 / 60));
  });
});
