import { describe, expect, it } from 'vitest';
import { ASSIST, holdableTiltDeg, MODE_LIMITS } from '../src/fc/assisted';
import { DEFAULT_DRONE } from '../src/config/drone';
import { ARENAS } from '../src/physics/arena';
import type { ControlFrame } from '../src/input/types';
import { attitudeDeg } from '../src/fc/level';
import { rotate, tiltDeg } from '../src/math/quat';
import { vec3 } from '../src/math/vec3';
import { airborneAt, type DroneState } from '../src/physics/state';
import type { Wind } from '../src/physics/wind';
import { FlightSim } from '../src/sim/flight-sim';
import { InputTimeline } from '../src/sim/input-timeline';
import type { FlightSample } from '../src/sim/sample';
import { CONFIG } from './helpers';

type Seg = [ms: number, sticks: Partial<ControlFrame>];
const START = vec3(-15, 20, 45); // clear of the field's trees for every run below

/** Flies segments (throttle centred unless set) from 20 m up, or from `start`; returns every 10 ms sample. */
function fly(mode: ControlFrame['mode'], segs: Seg[], opts: { wind?: Wind; start?: DroneState | null; open?: boolean; drone?: typeof DEFAULT_DRONE } = {}): FlightSample[] {
  const tl = new InputTimeline();
  let t = 0;
  for (const [ms, sticks] of segs) for (const end = t + ms; t < end; t += 4) tl.push({ t, roll: 0, pitch: 0, yaw: 0, throttle: 0.5, arm: true, mode, ...sticks });
  const sim = new FlightSim({ ...CONFIG, ...(opts.wind && { wind: opts.wind }), ...(opts.open && { arena: { ...ARENAS.grass, obstacles: [], movers: undefined } }), ...(opts.drone && { drone: opts.drone }) });
  if (opts.start !== null) sim.reset(sim.settings, opts.start ?? airborneAt(START));
  const out: FlightSample[] = [];
  for (let x = 0; x < t; x += 10) {
    sim.advanceTo(x, tl);
    out.push(sim.latest);
  }
  return out;
}
const last = (s: FlightSample[]) => s[s.length - 1]!.state;
const speed = (st: DroneState) => Math.hypot(st.vel.x, st.vel.z);

describe('DJI-style P mode', () => {
  it('centred sticks hold the spot and the height', () => {
    const end = last(fly('dji-p', [[6000, {}]]));
    expect(Math.hypot(end.pos.x - START.x, end.pos.z - START.z)).toBeLessThan(0.3);
    expect(Math.abs(end.pos.y - START.y)).toBeLessThan(0.3);
  });

  it('full forward flies along the nose at the top speed; releasing brakes to a stop and holds there', () => {
    const run = fly('dji-p', [[5000, { pitch: 1 }], [5000, {}]]);
    const cruising = run[499]!.state;
    expect(-cruising.vel.z * 3.6).toBeCloseTo(54, -1); // 54 km/h; the nose points −z at the start
    expect(Math.abs(cruising.vel.x)).toBeLessThan(0.3);
    const stopped = run[799]!.state; // 3 s after release
    expect(speed(stopped)).toBeLessThan(0.3);
    expect(Math.abs(last(run).pos.z - stopped.pos.z)).toBeLessThan(0.5); // stays put
    expect(Math.abs(last(run).pos.y - START.y)).toBeLessThan(0.5);
  });

  it('holds its spot in a 5 m/s crosswind to within about a metre', () => {
    const end = last(fly('dji-p', [[10_000, {}]], { wind: { speed: 5, from: 'left', gust: false } }));
    expect(Math.hypot(end.pos.x - START.x, end.pos.z - START.z)).toBeLessThan(1.5);
  });
});

describe('DJI-style A mode', () => {
  it('the stick sets a tilt; released, the craft levels but coasts on (no position hold) at the same height', () => {
    const run = fly('dji-a', [[2000, { pitch: 1 }], [2000, {}]]);
    expect(tiltDeg(run[199]!.state.q)).toBeCloseTo(MODE_LIMITS['dji-a'].tiltDeg, -1);
    const after = last(run);
    expect(tiltDeg(after.q)).toBeLessThan(3);
    expect(speed(after)).toBeGreaterThan(1.5); // still drifting 2 s after release
    expect(Math.abs(after.pos.y - START.y)).toBeLessThan(0.5);
  });

  it('drifts with the wind when the sticks are centred', () => {
    const end = last(fly('dji-a', [[6000, {}]], { wind: { speed: 5, from: 'left', gust: false } }));
    expect(Math.hypot(end.pos.x - START.x, end.pos.z - START.z)).toBeGreaterThan(5);
  });
});

describe('DJI-style S mode', () => {
  it('full forward reaches 97 km/h at about the same height; releasing brakes to a stop', () => {
    const run = fly('dji-s', [[6000, { pitch: 1 }], [5000, {}]], { open: true });
    const cruising = run[599]!.state;
    expect(-cruising.vel.z * 3.6).toBeCloseTo(97, -1);
    expect(Math.abs(cruising.pos.y - START.y)).toBeLessThan(2);
    expect(cruising.crashed).toBe(false);
    expect(speed(last(run))).toBeLessThan(0.3);
    expect(Math.abs(last(run).pos.y - START.y)).toBeLessThan(1);
  });

  it('a diagonal stick corner flies no faster than full stick straight', () => {
    const run = fly('dji-p', [[5000, { roll: 1, pitch: 1 }]], { open: true });
    expect(speed(last(run)) * 3.6).toBeCloseTo(54, -1);
  });

  it('is faster than P', () => {
    const top = (mode: 'dji-p' | 'dji-s') => speed(fly(mode, [[6000, { pitch: 1 }]], { open: true })[599]!.state);
    expect(top('dji-s')).toBeGreaterThan(top('dji-p') * 1.6);
  });

  it('a weak craft (thrust 2× its weight) tilts only as far as it can still hold the height', () => {
    const weak = { ...DEFAULT_DRONE, motorThrustKgf: (2 * DEFAULT_DRONE.massKg) / DEFAULT_DRONE.motorCount };
    expect(holdableTiltDeg(weak)).toBeLessThan(60);
    const run = fly('dji-s', [[6000, { pitch: 1 }]], { open: true, drone: weak });
    expect(Math.max(...run.map((s) => tiltDeg(s.state.q)))).toBeLessThan(holdableTiltDeg(weak) + 3);
    expect(Math.abs(last(run).pos.y - START.y)).toBeLessThan(2);
  });
});

describe('P, S and A: throttle, limits, landing', () => {
  for (const mode of ['dji-p', 'dji-s', 'dji-a'] as const) {
    it(`${mode}: throttle up climbs at the set rate, centre holds the new height`, () => {
      const run = fly(mode, [[3000, { throttle: 1 }], [3000, {}]]);
      expect(run[299]!.state.vel.y).toBeCloseTo(ASSIST.climb, 0);
      const h = run[349]!.state.pos.y;
      expect(Math.abs(last(run).pos.y - h)).toBeLessThan(0.3);
    });

    it(`${mode}: full roll and pitch never tilt past the limit (no flips)`, () => {
      const run = fly(mode, [[3000, { roll: 1, pitch: -1 }]]);
      expect(Math.max(...run.map((s) => tiltDeg(s.state.q)))).toBeLessThan(MODE_LIMITS[mode].tiltDeg + 4); // a brief overshoot as it snaps over
    });

    it(`${mode}: full throttle down from 20 m lands softly`, () => {
      const run = fly(mode, [[20_000, { throttle: 0 }]]);
      expect(last(run).landed).toBe(true);
      expect(last(run).crashed).toBe(false);
    });

    it(`${mode}: takes off from the pad with throttle up`, () => {
      const run = fly(mode, [[500, { throttle: 0 }], [2000, { throttle: 1 }]], { start: null });
      expect(last(run).pos.y).toBeGreaterThan(3);
      expect(last(run).crashed).toBe(false);
    });
  }
});

// CREAFLY：鍵盤按住 ← / → 時，原作在頂風下會前後來回甩（機頭被大傾角帶著轉 → 速度座標跟著轉的正回饋）
describe('CREAFLY: holding a side stick in light wind stays steady', () => {
  const noseDeg = (s: FlightSample) => {
    const f = rotate(s.state.q, vec3(0, 0, -1));
    return Math.atan2(-f.x, -f.z) / (Math.PI / 180);
  };
  const ramp = (stick: 'roll' | 'yaw', v: number): Seg[] => [[250, { [stick]: v / 2 }], [4750, { [stick]: v }]];
  for (const mode of ['dji-p', 'dji-s'] as const)
    for (const side of [-1, 1]) {
      it(`${mode}: full ${side < 0 ? 'left' : 'right'} roll for 5 s in a 1 m/s head wind: no pitch swings, the nose holds`, () => {
        const run = fly(mode, ramp('roll', side), { wind: { speed: 1, from: 'head', gust: false }, open: true });
        const settled = run.slice(150);
        const pitch = settled.map((s) => attitudeDeg(s.state.q).pitch);
        expect(Math.max(...pitch) - Math.min(...pitch)).toBeLessThan(10);
        expect(Math.max(...settled.map((s) => Math.abs(noseDeg(s))))).toBeLessThan(5);
        expect(Math.abs(last(run).vel.x)).toBeGreaterThan(MODE_LIMITS[mode].speed! - 1);
      });
    }

  it('dji-p: full yaw turns at the set rate and centred yaw holds the new heading', () => {
    const run = fly('dji-p', [[1500, { yaw: 1 }], [2000, {}]], { open: true });
    const turned = noseDeg(run[130]!) - noseDeg(run[30]!);
    expect(turned).toBeCloseTo(-ASSIST.yawDegS, -1); // 右轉＝繞 +Y 負向，約 90°/s
    expect(Math.abs(noseDeg(run[run.length - 1]!) - noseDeg(run[200]!))).toBeLessThan(1);
  });

  it('dji-p: roll and yaw together (a sideways orbit) stays upright and steady', () => {
    const run = fly('dji-p', [[6000, { roll: 1, yaw: -0.5 }]], { wind: { speed: 1, from: 'head', gust: false }, open: true });
    expect(Math.max(...run.map((s) => tiltDeg(s.state.q)))).toBeLessThan(MODE_LIMITS['dji-p'].tiltDeg + 4);
    expect(last(run).crashed).toBe(false);
  });
});
