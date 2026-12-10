import { describe, expect, it } from 'vitest';
import { collisionRadiusM, DEFAULT_DRONE } from '../src/config/drone';
import { fromAxisAngle, IDENTITY, tiltDeg, type Quat } from '../src/math/quat';
import { DEG, vec3 } from '../src/math/vec3';
import { ARENAS } from '../src/physics/arena';
import { DRUMS } from '../src/physics/obstacles';
import { airborneAt, type DroneState } from '../src/physics/state';
import { isUpright, wreckStep, type WreckInput } from '../src/physics/wreck';

const R = collisionRadiusM(DEFAULT_DRONE);
const DT = 0.002;
const wreck = (pos = vec3(15, 10, 45), q: Quat = IDENTITY): DroneState => ({ ...airborneAt(pos, q), crashed: true, crashReason: '撞到樹' });
const OFF: WreckInput = { arm: false, roll: 0, pitch: 0 };
function run(s: DroneState, ms: number, input: WreckInput = OFF, arena = ARENAS.grass): DroneState {
  for (let i = 0; i < ms / 2; i++) s = wreckStep(s, input, DEFAULT_DRONE, arena, DT);
  return s;
}

describe('CREAFLY：墜毀後的殘骸', () => {
  it('在半空墜毀不會掛在那裡：掉到地上停住，墜毀原因留著', () => {
    const s = run(wreck(), 3000, { ...OFF, arm: true });
    expect(s.landed).toBe(true);
    expect(s.crashed).toBe(true);
    expect(s.crashReason).toBe('撞到樹');
    expect(s.pos.y).toBeCloseTo(R, 2);
  });

  it('偏正的停成正面朝上，偏倒的停成翻倒（機頭方向不變）', () => {
    expect(tiltDeg(run(wreck(vec3(15, 3, 45), fromAxisAngle(vec3(1, 0, 0), 60 * DEG)), 2000, { ...OFF, arm: true }).q)).toBeLessThan(1);
    expect(tiltDeg(run(wreck(vec3(15, 3, 45), fromAxisAngle(vec3(0, 0, 1), 120 * DEG)), 2000, { ...OFF, arm: true }).q)).toBeGreaterThan(179);
  });

  it('掉在鼓上就停在鼓面上', () => {
    const d = DRUMS[0]!;
    const s = run(wreck(vec3(d.center.x, 8, d.center.z)), 3000, { ...OFF, arm: true }, ARENAS.dome);
    expect(s.landed).toBe(true);
    expect(s.pos.y).toBeGreaterThan(3);
  });

  it('正面朝上：還解鎖著就等；上鎖再解鎖才恢復成停在地上', () => {
    const down = run(wreck(vec3(15, 2, 45)), 2000, { ...OFF, arm: true });
    expect(down.crashed).toBe(true);
    const off = run(down, 10, OFF);
    expect(off).toMatchObject({ crashed: true, rearm: true });
    const back = run(off, 10, { ...OFF, arm: true });
    expect(back).toMatchObject({ crashed: false, crashReason: null, landed: true });
    expect(back.rearm).toBeUndefined();
  });

  it('翻倒：沒開翻龜推桿沒用；開翻龜、解鎖、推俯仰或橫滾，一秒內翻正，上鎖再解鎖後恢復', () => {
    const flipped = run(wreck(vec3(15, 2, 45), fromAxisAngle(vec3(0, 0, 1), 170 * DEG)), 2000, { ...OFF, arm: true });
    expect(tiltDeg(flipped.q)).toBeGreaterThan(179);
    expect(tiltDeg(run(flipped, 1000, { arm: true, turtle: false, roll: 0, pitch: 1 }).q)).toBeGreaterThan(179);
    for (const stick of [{ roll: 0, pitch: 1 }, { roll: 0, pitch: -1 }, { roll: 1, pitch: 0 }, { roll: -0.8, pitch: 0.2 }]) {
      const up = run(flipped, 1000, { arm: true, turtle: true, ...stick });
      expect(isUpright(up)).toBe(true);
      expect(up.crashed).toBe(true); // 還解鎖著
      expect(run(run(up, 10, OFF), 10, { ...OFF, arm: true })).toMatchObject({ crashed: false, landed: true });
    }
  });

  it('翻到一半放開就倒回去；翻龜開著但沒解鎖也不會翻', () => {
    const flipped = run(wreck(vec3(15, 2, 45), fromAxisAngle(vec3(0, 0, 1), 170 * DEG)), 2000, { ...OFF, arm: true });
    const half = run(flipped, 200, { arm: true, turtle: true, roll: 0, pitch: 1 }); // 約 60°
    expect(tiltDeg(half.q)).toBeLessThan(150);
    expect(tiltDeg(run(half, 10, { arm: true, turtle: true, roll: 0, pitch: 0 }).q)).toBeGreaterThan(179);
    expect(tiltDeg(run(flipped, 1000, { arm: false, turtle: true, roll: 0, pitch: 1 }).q)).toBeGreaterThan(179);
  });
});

describe('CREAFLY：自由飛行裡摔機、翻龜、再飛（整段流程，固定步長）', () => {
  it('翻到肚子朝上摔下來 → 翻龜翻正 → 上鎖再解鎖 → 起飛，下一次起飛是新的一筆紀錄', async () => {
    const { Session } = await import('../src/training/session');
    const { NEUTRAL } = await import('../src/sim/input-timeline');
    const { NO_WIND } = await import('../src/physics/wind');
    const { FC } = await import('./helpers');
    const s = new Session({
      drone: DEFAULT_DRONE, arena: ARENAS.grass, fc: FC, skill: null, mode: 'practice',
      segment: 'prep', speed: 1, startAltitude: 10, punchThrottle: null, wind: NO_WIND, mistake: null, side: null,
    });
    const FRAME = 1000 / 60;
    const go = (ms: number, f: Partial<WreckInput & { throttle: number; yaw: number }> = {}, until?: () => boolean) => {
      for (let i = 0; i < Math.round(ms / FRAME) && !until?.(); i++) {
        const armed = f.arm ?? true;
        s.advance(FRAME, { ...NEUTRAL, mode: 'acro', ...f, arm: armed, throttle: armed ? f.throttle ?? 0 : 0 }, armed);
      }
    };
    go(1500, { throttle: 0.8 });
    expect(s.latest.state.pos.y).toBeGreaterThan(5);
    go(2000, { throttle: 0.3, roll: 1 }, () => tiltDeg(s.latest.state.q) > 150);
    go(20000, { arm: false }, () => s.latest.state.landed);
    expect(s.latest.state).toMatchObject({ crashed: true, landed: true });
    expect(tiltDeg(s.latest.state.q)).toBeGreaterThan(179);
    go(1000, { arm: false });
    expect(s.log.all.length).toBe(1); // 摔機那一筆已記下

    go(500, { arm: false, turtle: true });
    go(1500, { turtle: true, pitch: 1 }, () => isUpright(s.latest.state));
    expect(isUpright(s.latest.state)).toBe(true);
    go(100, { arm: false });
    go(100, {});
    expect(s.latest.state).toMatchObject({ crashed: false, landed: true });
    go(1500, { throttle: 0.8 });
    expect(s.latest.state.pos.y).toBeGreaterThan(2);
    go(20000, { throttle: 0.2 }, () => s.latest.state.landed || s.latest.state.crashed);
    go(1000, { arm: false });
    expect(s.log.all.length).toBe(2); // 翻正後那次起飛另外記一筆
  });
});
