import { describe, expect, it } from 'vitest';
import { DEFAULT_DRONE, GRAVITY } from '../src/config/drone';
import { activeFlight, DEFAULT_SETTINGS, validateSettings } from '../src/config/settings';
import type { ControlFrame } from '../src/input/types';
import { DEG, length, vec3, type Vec3 } from '../src/math/vec3';
import { ARENAS } from '../src/physics/arena';
import { aero, mix, motorTorque, QUAD, quadSpec, quadStep } from '../src/physics/quad';
import { RATE_BODY } from '../src/physics/flight-model';
import { airborneAt, type DroneState } from '../src/physics/state';
import { step } from '../src/physics/step';
import { NO_WIND } from '../src/physics/wind';
import { FlightSim } from '../src/sim/flight-sim';
import { InputTimeline } from '../src/sim/input-timeline';
import { flightFor } from '../src/training/training-run';
import { FC } from './helpers';
import { hoverStick } from '../src/fc/command';

const Q = quadSpec(DEFAULT_DRONE);
const W = DEFAULT_DRONE.massKg * GRAVITY;
const UP = vec3(0, 1, 0);

/** 直接餵飛行模型：每 2 ms 一步，回傳每步的狀態。 */
function run(target: (t: number) => Vec3, ms: number, model: 'quad' | 'teaching' = 'quad', opts: { thrust?: number; armed?: (t: number) => boolean; start?: DroneState } = {}): DroneState[] {
  let s = opts.start ?? airborneAt(vec3(0, 30, 45));
  const out: DroneState[] = [];
  for (let t = 0; t < ms; t += 2) {
    const armed = opts.armed?.(t) ?? true;
    const cmd = { rateTarget: target(t), thrust: armed ? (opts.thrust ?? W) : 0, armed };
    s = model === 'quad' ? quadStep(s, cmd, DEFAULT_DRONE, ARENAS.grass, undefined, undefined, t) : step(s, cmd, DEFAULT_DRONE, ARENAS.grass, undefined, undefined, t);
    out.push(s);
  }
  return out;
}

/** 從靜止打到 670°/s、0.4 秒後放桿：到 90% 的時間、最高、放桿後幾毫秒停下。 */
function stepResponse(axis: 'y' | 'z', model: 'quad' | 'teaching') {
  const target = 670 * DEG;
  const rows = run((t) => (t < 400 ? { ...vec3(), [axis]: target } : vec3()), 800, model);
  const rate = (s: DroneState) => s.omega[axis] / DEG;
  const t90 = rows.findIndex((s) => rate(s) > 603) * 2;
  const peak = Math.max(...rows.map(rate));
  const stop = rows.findIndex((s, i) => i * 2 > 400 && Math.abs(rate(s)) < 30) * 2 - 400;
  const after = rows.slice(200).map(rate);
  return { t90, peak, stop, rebound: -Math.min(...after) };
}

function fly(frame: (t: number) => Partial<ControlFrame>, ms: number, flight: typeof QUAD | undefined, start?: DroneState): FlightSim {
  const tl = new InputTimeline();
  for (let t = 0; t < ms; t += 4) tl.push({ t, roll: 0, pitch: 0, yaw: 0, throttle: 0, arm: true, mode: 'acro', ...frame(t) });
  const sim = new FlightSim({ drone: DEFAULT_DRONE, arena: ARENAS.grass, fc: FC, flight });
  if (start) sim.reset(sim.settings, start);
  sim.advanceTo(ms, tl);
  return sim;
}

describe('CREAFLY：擬真物理－混控器', () => {
  it('四顆馬達推力加起來就是要的力矩與總推力（沒飽和時）', () => {
    const torque = vec3(0.05, 0.02, -0.04);
    const m = mix(W, torque, Q);
    const back = motorTorque(m, Q);
    expect(m.reduce((a, b) => a + b, 0)).toBeCloseTo(W, 6);
    expect(back.x).toBeCloseTo(torque.x, 6);
    expect(back.y).toBeCloseTo(torque.y, 6);
    expect(back.z).toBeCloseTo(torque.z, 6);
  });

  it('飽和時照 airmode：每顆都在怠速與最大之間；零油門照樣轉得動（整體推力被墊高）', () => {
    for (const m of [mix(0, vec3(0.5, 0, 0), Q), mix(60, vec3(0, 0, -3), Q), mix(W, vec3(0, 5, 0), Q)]) {
      for (const v of m) {
        expect(v).toBeGreaterThanOrEqual(Q.idleN - 1e-9);
        expect(v).toBeLessThanOrEqual(Q.maxMotorN + 1e-9);
      }
    }
    expect(motorTorque(mix(0, vec3(0.5, 0, 0), Q), Q).x).toBeCloseTo(0.5, 6);
  });
});

describe('CREAFLY：擬真物理－PID 與馬達', () => {
  it('懸停：給剛好的推力就停在原地、機身不動，四顆一樣', () => {
    const rows = run(() => vec3(), 3000);
    const end = rows.at(-1)!;
    expect(Math.abs(end.pos.y - 30)).toBeLessThan(0.05);
    expect(length(end.omega)).toBeLessThan(1e-6);
    for (const m of end.quad!.motors) expect(m).toBeCloseTo(W / 4, 6);
  });

  it('翻滾：比教學模型慢一點才到（馬達要時間），但不超調、放桿很快停', () => {
    const quad = stepResponse('z', 'quad');
    const teaching = stepResponse('z', 'teaching');
    expect(quad.t90).toBeGreaterThan(teaching.t90);
    expect(quad.t90).toBeLessThan(130);
    expect(quad.peak).toBeLessThan(670 * 1.05);
    expect(quad.stop).toBeLessThan(160);
    expect(quad.rebound).toBeLessThan(30);
  });

  it('放桿後多轉的角度≈角速度 × rateLagS（示範駕駛照這個提前放桿）', () => {
    for (const model of ['quad', 'teaching'] as const) {
      const rows = run((t) => (t < 600 ? vec3(0, 0, 670 * DEG) : vec3()), 1500, model);
      const carryDeg = rows.slice(300).reduce((a, s) => a + (s.omega.z / DEG) * 0.002, 0);
      const lag = (model === 'quad' ? QUAD : RATE_BODY).rateLagS(DEFAULT_DRONE);
      expect(carryDeg / (670 * lag)).toBeGreaterThan(0.9);
      expect(carryDeg / (670 * lag)).toBeLessThan(1.1);
    }
  });

  it('偏航比翻滾慢（只靠槳的反扭力），一樣不超調', () => {
    const yaw = stepResponse('y', 'quad');
    expect(yaw.t90).toBeGreaterThan(stepResponse('z', 'quad').t90);
    expect(yaw.t90).toBeLessThan(200);
    expect(yaw.peak).toBeLessThan(670 * 1.05);
  });

  it('空中上鎖：馬達停、機身不會自己轉，直直掉下去', () => {
    const rows = run(() => vec3(), 1500, 'quad', { armed: (t) => t < 300 });
    const end = rows.at(-1)!;
    expect(end.quad!.motors.every((m) => m < 1e-3)).toBe(true);
    expect(length(end.omega)).toBeLessThan(1e-6);
    expect(end.vel.y).toBeLessThan(-5);
  });

  it('同樣輸入同樣輸出（示範、回放靠這個）', () => {
    const a = run((t) => vec3(Math.sin(t / 50), 0.3, Math.cos(t / 70)), 1500).at(-1)!;
    const b = run((t) => vec3(Math.sin(t / 50), 0.3, Math.cos(t / 70)), 1500).at(-1)!;
    expect(a).toEqual(b);
  });
});

describe('CREAFLY：擬真物理－空氣', () => {
  const hover = W / 4;
  it('地面效應：貼地多一點推力，0.4 m 以上沒有', () => {
    expect(aero(vec3(), UP, 0.12, hover, Q).factor).toBeGreaterThan(1.05);
    expect(aero(vec3(), UP, 0.5, hover, Q).factor).toBeCloseTo(1, 6);
  });

  it('順著推力方向飛（前飛、往上衝）槳會卸載，推力變少', () => {
    const tilted = vec3(0, Math.cos(60 * DEG), -Math.sin(60 * DEG));
    expect(aero(vec3(0, 0, -25), tilted, 30, hover * 3, Q).factor).toBeLessThan(0.85);
  });

  it('槳洗／渦環：垂直往下掉進自己的氣流推力掉、會抖；有側向速度、或只是怠速往下掉就不會', () => {
    const vh = Math.sqrt(hover / (2 * 1.225 * Q.diskAreaM2));
    const sinking = aero(vec3(0, -vh, 0), UP, 30, hover, Q);
    expect(sinking.wash).toBeGreaterThan(0.9);
    expect(sinking.factor).toBeLessThan(0.8);
    expect(aero(vec3(2 * vh, -vh, 0), UP, 30, hover, Q).wash).toBe(0);
    expect(aero(vec3(0, -vh, 0), UP, 30, hover, Q, Q.idleN).wash).toBeLessThan(0.2);
  });
});

describe('CREAFLY：擬真物理－整機', () => {
  it('從停機坪解鎖、推油門起飛，收油門回來落地', () => {
    const hover = hoverStick(FC, DEFAULT_DRONE);
    const sim = fly((t) => ({ arm: t > 200, mode: 'angle', throttle: t < 1000 ? 0 : t < 1800 ? 0.6 : t < 4000 ? hover - 0.06 : hover - 0.03 }), 20000, QUAD);
    expect(sim.latest.state.pos.y).toBeLessThan(0.2);
    const s = sim.latest.state;
    expect(s.crashed).toBe(false);
    expect(s.landed).toBe(true);
    expect(s.quad).toBeDefined();
  });

  it('全油門極速比教學模型低（前飛槳卸載），但還是 100 km/h 以上', () => {
    const start = airborneAt(vec3(0, 60, 150), { w: Math.cos(-35 * DEG), x: Math.sin(-35 * DEG), y: 0, z: 0 });
    const speed = (flight?: typeof QUAD) => { const v = fly(() => ({ throttle: 1 }), 5000, flight, start).latest.state.vel; return Math.hypot(v.x, v.z); };
    const quad = speed(QUAD);
    expect(quad).toBeLessThan(speed(undefined));
    expect(quad * 3.6).toBeGreaterThan(100);
  });

  it('樣本的推力是四顆馬達的實際推力（剛解鎖還在怠速）', () => {
    const sim = fly(() => ({ throttle: 0 }), 500, QUAD);
    expect(sim.latest.thrust).toBeCloseTo(4 * Q.idleN, 3);
  });
});

describe('CREAFLY：飛行物理設定', () => {
  it('預設是教學模型；舊存檔沒有這欄也讀得進來；不認得的值擋下', () => {
    expect(activeFlight(DEFAULT_SETTINGS)).toBeUndefined();
    const { physics: _p, ...old } = DEFAULT_SETTINGS;
    expect(validateSettings(old)).toMatchObject({ physics: 'teaching' });
    expect(activeFlight({ ...DEFAULT_SETTINGS, physics: 'realistic' })).toBe(QUAD);
    expect(typeof validateSettings({ ...DEFAULT_SETTINGS, physics: 'magic' })).toBe('string');
  });

  it('擬真模式：正確示範也用擬真飛；錯誤示範與例外清單上的招式用教學模型；自己飛一律擬真', async () => {
    const { skillById } = await import('../src/skills/catalog');
    const skill = skillById('backflip');
    const odd = skillById('tic-toc'); // 在 TEACHING_DEMO_ONLY 清單上
    expect(flightFor({ flight: QUAD, skill, mode: 'demo', mistake: null })).toBe(QUAD);
    expect(flightFor({ flight: QUAD, skill, mode: 'demo', mistake: 'throttle-held' })).toBeUndefined();
    expect(flightFor({ flight: QUAD, skill: odd, mode: 'demo', mistake: null })).toBeUndefined();
    expect(flightFor({ flight: QUAD, skill: odd, mode: 'practice', mistake: null })).toBe(QUAD);
    expect(flightFor({ flight: undefined, skill, mode: 'demo', mistake: null })).toBeUndefined();
    const { Session } = await import('../src/training/session');
    const cfg = { drone: DEFAULT_DRONE, arena: ARENAS.grass, fc: FC, skill, segment: 'prep', speed: 1, startAltitude: 10, punchThrottle: null, wind: NO_WIND, mistake: null, side: null, flight: QUAD } as const;
    const flightOf = (s: InstanceType<typeof Session>) => (s as unknown as { sim: FlightSim }).sim.settings.flight;
    expect(flightOf(new Session({ ...cfg, mode: 'demo' }))).toBe(QUAD);
    expect(flightOf(new Session({ ...cfg, mode: 'demo', mistake: 'throttle-held' }))).toBeUndefined();
    expect(flightOf(new Session({ ...cfg, mode: 'practice' }))).toBe(QUAD);
  });
});
