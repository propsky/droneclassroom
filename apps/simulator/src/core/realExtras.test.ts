// 真實物理的細項：風、定高輔助、地面效應／槳流開關、墜毀倒回、停留任務點、關卡強制真實物理。
// 走與 main.ts 相同的 tickRecordedLevel。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_REAL_OPTIONS, type LevelDef, type RealFlightOptions } from '@creafly/shared';
import { advanceSimTick, droneState, flags, HOME_POSITION, realFlight, simNowMs, simTime, TICK_HZ } from './droneState';
import { applyLoadLevel, armLevelStart, levelState } from './level';
import { setFlightPhysics, setRealOptions, type ControlFrame } from './physics';
import { setMode } from './program';
import { tickRecordedLevel } from './simTick';
import { RealFlight } from './realFlight';
import { RealOptions } from './realOptions';
import { CrashRewind } from './crashRewind';
import { bus } from './events';

const levelsDir = join(__dirname, '../../public/levels');
const read = (n: number): LevelDef[] => JSON.parse(readFileSync(join(levelsDir, `chapter${n}.json`), 'utf-8')).levels;
const ch1 = read(1);
const ch4 = read(4);

const idle: ControlFrame = { lift: 0, forward: 0, right: 0, yawDelta: 0, wantsTakeoff: false, anyInput: false };
const stick = (f: Partial<ControlFrame>): ControlFrame => ({ ...idle, anyInput: true, ...f });

function tick(n: number, frame: ControlFrame | ((i: number) => ControlFrame) = idle): void {
  for (let i = 0; i < n; i++) {
    advanceSimTick();
    tickRecordedLevel(simNowMs(), typeof frame === 'function' ? frame(i) : frame);
  }
}

const WALL: LevelDef = {
  id: '9-1',
  name: '測試牆',
  rings: [],
  obstacles: [{ type: 'cube', solid: true, x: 0, y: 2, z: -12, size: 4 }],
};
const WINDY: LevelDef = { id: '9-2', name: '測試風', rings: [], obstacles: [], wind: { fromDeg: 90, speed: 3 } };
const HOLD: LevelDef = {
  id: '9-3',
  name: '測試停留',
  rings: [],
  obstacles: [],
  passZones: [{ x: 0, z: 0, label: '停住', type: 'altitude', minY: 1.5, maxY: 2.5, holdSec: 1, maxSpeed: 0.4 }],
};

function load(level: LevelDef, opts: Partial<RealFlightOptions> = {}): void {
  levelState.levels = [...ch1, ...ch4, WALL, WINDY, HOLD];
  simTime.tick = 1000;
  applyLoadLevel(level.id);
  setFlightPhysics('real');
  setRealOptions({ ...DEFAULT_REAL_OPTIONS, ...opts });
  armLevelStart();
  flags.countdownActive = false;
}

/** 起飛到 y 附近（定高輔助：推桿；手動油門：簡單的高度控制） */
function climbTo(y: number): void {
  if (RealOptions.effective().altHold) {
    for (let i = 0; i < 900 && droneState.position.y < y; i++) tick(1, stick({ lift: 1 }));
    tick(60);
    return;
  }
  for (let i = 0; i < 900; i++) {
    const vz = droneState.velocity.y * TICK_HZ;
    const want = Math.max(-1, Math.min(1, (y - droneState.position.y) * 1.2));
    const target = RealFlight.HOVER * (1 + 0.5 * (want - vz));
    tick(1, stick({ lift: realFlight.throttle < target - 0.01 ? 1 : realFlight.throttle > target + 0.01 ? -1 : 0 }));
    if (Math.abs(droneState.position.y - y) < 0.1 && Math.abs(vz) < 0.15 && i > 60) break;
  }
}

beforeEach(() => {
  setMode('manual');
  flags.physics = 'arcade';
  flags.paused = false;
  flags.countdownActive = false;
  RealOptions.setUser({ ...DEFAULT_REAL_OPTIONS });
});

describe('風', () => {
  it('關卡寫了側風：放開搖桿會被吹走；風關掉就不會', () => {
    load(WINDY, { altHold: true });
    climbTo(3);
    const x0 = droneState.position.x;
    tick(300);
    // 從右邊（+X）吹來 → 往 -X 漂
    expect(droneState.position.x).toBeLessThan(x0 - 2);
    expect(Math.hypot(RealFlight.lastWind.x, RealFlight.lastWind.z)).toBeGreaterThan(2.5);

    load(WINDY, { altHold: true, wind: 'off' });
    climbTo(3);
    const x1 = droneState.position.x;
    tick(300);
    expect(Math.abs(droneState.position.x - x1)).toBeLessThan(0.05);
  });

  it('自由練習的強風在沒寫風的關卡也會吹；離地越近越弱', () => {
    load(ch1[2]!, { wind: 'strong' });
    expect(RealOptions.wind()).not.toBeNull();
    const out = { x: 0, z: 0 };
    const low = Math.hypot(...Object.values(RealOptions.windAt(5000, HOME_POSITION.y, out)));
    const high = Math.hypot(...Object.values(RealOptions.windAt(5000, 5, out)));
    expect(low).toBeLessThan(high * 0.7);
    // 同一 tick 同一高度永遠一樣（重播吹同一陣風）
    expect(RealOptions.windAt(777, 3, { x: 0, z: 0 })).toEqual(RealOptions.windAt(777, 3, { x: 0, z: 0 }));
  });

  it('程式模式有風：飛控頂著風，指令照樣完成、停在目標附近', async () => {
    load(WINDY);
    const { runProgram, programState } = await import('./program');
    setMode('program');
    runProgram('await CREAFLY.takeoff(3); await CREAFLY.forward(4);');
    for (let i = 0; i < 1500 && programState.running; i++) {
      tick(1);
      await new Promise((r) => setImmediate(r));
    }
    expect(programState.running).toBe(false);
    expect(Math.abs(droneState.position.x)).toBeLessThan(0.3);
    expect(droneState.position.z).toBeCloseTo(-4, 0);
  });
});

describe('定高輔助、地面效應、槳流開關', () => {
  it('定高輔助：推桿上升、放開守住高度', () => {
    load(ch1[2]!, { altHold: true });
    tick(60, stick({ lift: 1 }));
    expect(droneState.isFlying).toBe(true);
    tick(90);
    const y = droneState.position.y;
    tick(180);
    expect(Math.abs(droneState.position.y - y)).toBeLessThan(0.03);
  });

  it('地面效應關掉：懸停油門貼地也飛不起來', () => {
    load(ch1[2]!, { groundEffect: false });
    realFlight.throttle = RealFlight.HOVER;
    tick(120);
    expect(droneState.isGrounded).toBe(true);
    load(ch1[2]!, { groundEffect: true });
    realFlight.throttle = RealFlight.HOVER;
    tick(120);
    expect(droneState.isFlying).toBe(true);
  });

  it('槳流關掉：急降再補油門也不抖', () => {
    const shake = (wash: boolean): number => {
      load(ch1[2]!, { propWash: wash });
      droneState.position.y = 20;
      droneState.isGrounded = false;
      droneState.isFlying = true;
      RealFlight.hover();
      realFlight.throttle = 0.1;
      tick(50);
      realFlight.throttle = 0.7;
      let m = 0;
      for (let i = 0; i < 40; i++) {
        tick(1);
        m = Math.max(m, Math.abs(realFlight.pitch), Math.abs(realFlight.roll));
      }
      return m;
    };
    expect(shake(true)).toBeGreaterThan(0.005);
    expect(shake(false)).toBe(0);
  });
});

describe('墜毀與倒回', () => {
  it('高速撞牆：停 1.5 秒，倒回約 5 秒前的位置懸停接著飛', () => {
    load(WALL, { altHold: true });
    const crashes: number[] = [];
    const rewinds: number[] = [];
    const off1 = bus.on('crash', ({ speed }) => crashes.push(speed));
    const off2 = bus.on('rewind', ({ seconds }) => rewinds.push(seconds));
    climbTo(2);
    tick(240, stick({ forward: 1 }));
    expect(crashes.length).toBe(1);
    expect(crashes[0]).toBeGreaterThan(CrashRewind.WALL_MPS);
    expect(CrashRewind.active()).toBe(true);
    const crashed = { ...droneState.position };
    tick(CrashRewind.FREEZE_TICKS + 5);
    expect(CrashRewind.active()).toBe(false);
    expect(rewinds.length).toBe(1);
    expect(rewinds[0]).toBeGreaterThan(3);
    expect(droneState.position.z).toBeGreaterThan(crashed.z + 2);
    expect(droneState.isFlying).toBe(true);
    // 懸停住，不會掉下去
    const y = droneState.position.y;
    tick(120);
    expect(Math.abs(droneState.position.y - y)).toBeLessThan(0.1);
    off1();
    off2();
  });

  it('慢慢碰牆不會墜毀；細項關掉也不會', () => {
    load(WALL, { altHold: true });
    let n = 0;
    const off = bus.on('crash', () => n++);
    climbTo(2);
    tick(240, stick({ forward: 0.25 }));
    expect(n).toBe(0);
    load(WALL, { altHold: true, crash: false });
    climbTo(2);
    tick(240, stick({ forward: 1 }));
    expect(n).toBe(0);
    off();
  });

  it('重重摔地是墜毀，不算「落地」；倒回後輕輕降落才過', () => {
    load(ch1[0]!); // 1-0：起飛 ≥ 0.5m → 落地
    climbTo(4);
    expect(levelState.zoneProgress[0]).toBe(true);
    RealFlight.cut();
    let crashed = false;
    const off = bus.on('crash', () => (crashed = true));
    tick(120);
    expect(crashed).toBe(true);
    expect(levelState.zoneProgress[1]).toBe(false);
    tick(CrashRewind.FREEZE_TICKS);
    expect(droneState.isFlying).toBe(true);
    expect(levelState.zoneProgress[1]).toBe(false);
    // 慢慢降
    for (let i = 0; i < 900 && !droneState.isGrounded; i++) {
      const vz = droneState.velocity.y * TICK_HZ;
      tick(1, stick({ lift: vz < -0.6 ? 1 : realFlight.throttle > RealFlight.HOVER * 0.85 ? -1 : 0 }));
    }
    expect(levelState.zoneProgress[1]).toBe(true);
    off();
  });

  it('程式模式不墜毀', async () => {
    load(WALL);
    const { runProgram, programState } = await import('./program');
    setMode('program');
    let n = 0;
    const off = bus.on('crash', () => n++);
    runProgram('await CREAFLY.takeoff(2); await CREAFLY.forward(14);');
    for (let i = 0; i < 1200 && programState.running; i++) {
      tick(1);
      await new Promise((r) => setImmediate(r));
    }
    expect(n).toBe(0);
    off();
  });
});

describe('停留的任務點、關卡強制真實物理', () => {
  it('holdSec：飛過去不算，停住 1 秒才算', () => {
    load(HOLD, { altHold: true });
    tick(200, stick({ lift: 1 })); // 一路往上衝過 1.5–2.5m
    expect(levelState.zoneProgress[0]).toBe(false);
    for (let i = 0; i < 600 && droneState.position.y > 2; i++) tick(1, stick({ lift: -1 }));
    tick(30);
    expect(levelState.zoneProgress[0]).toBe(false);
    tick(70);
    expect(levelState.zoneProgress[0]).toBe(true);
  });

  it('第 4 章一定是真實物理，切不回簡易；細項照關卡鎖住', () => {
    load(ch4[2]!, { altHold: false });
    expect(RealOptions.levelForcesPhysics()).toBe(true);
    setFlightPhysics('arcade');
    expect(flags.physics).toBe('real');
    expect(RealOptions.effective().altHold).toBe(true); // 4-3 強制定高輔助
    expect(RealOptions.forcedKeys()).toContain('altHold');
  });

  it('4-1 懸停：照儀表控油門就過得了', () => {
    load(ch4[0]!);
    let done = false;
    const off = bus.on('level-complete', () => (done = true));
    climbTo(2);
    tick(240, () => {
      const vz = droneState.velocity.y * TICK_HZ;
      return stick({ lift: vz < -0.05 ? 1 : vz > 0.05 ? -1 : 0 });
    });
    expect(levelState.zoneProgress[1]).toBe(true);
    for (let i = 0; i < 1200 && !done; i++) {
      const vz = droneState.velocity.y * TICK_HZ;
      tick(1, stick({ lift: vz < -0.6 ? 1 : realFlight.throttle > RealFlight.HOVER * 0.85 ? -1 : 0 }));
    }
    expect(done).toBe(true);
    off();
  });

  it('4-3 慣性：提早放開停在 8 m 處就過第二步', () => {
    load(ch4[2]!);
    climbTo(2);
    for (let i = 0; i < 600 && droneState.position.z > -5.5; i++) tick(1, stick({ forward: 0.6 }));
    for (let i = 0; i < 400 && !levelState.zoneProgress[1]; i++) {
      const vz = droneState.velocity.z * TICK_HZ; // 往前是 -Z
      const err = -8 - droneState.position.z;
      tick(1, stick({ forward: Math.max(-1, Math.min(1, -(err * 0.6 - vz * 0.9))) }));
    }
    expect(levelState.zoneProgress[1]).toBe(true);
  });
});
