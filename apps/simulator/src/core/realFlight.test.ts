import { beforeEach, describe, expect, it } from 'vitest';
import {
  advanceSimTick,
  droneState,
  flags,
  HOME_POSITION,
  realFlight,
  resetDroneState,
  simTime,
  TICK_HZ,
} from './droneState';
import {
  applyManualControls,
  applyRealControls,
  integrate,
  integrateReal,
  setFlightPhysics,
  type ControlFrame,
} from './physics';
import { RealFlight, type RealFlightTuning } from './realFlight';
import { bus } from './events';

const idle: ControlFrame = { lift: 0, forward: 0, right: 0, yawDelta: 0, wantsTakeoff: false, anyInput: false };
const stick = (f: Partial<ControlFrame>): ControlFrame => ({ ...idle, anyInput: true, ...f });

function real(frame: ControlFrame | null, ticks = 1, tune?: RealFlightTuning): void {
  for (let i = 0; i < ticks; i++) {
    advanceSimTick();
    applyRealControls(frame, tune);
    integrateReal(tune);
  }
}

/** 放到高空、懸停，方便量水平速度不撞地 */
function hoverAt(y: number): void {
  resetDroneState();
  droneState.position.y = y;
  droneState.isGrounded = false;
  droneState.isFlying = true;
  RealFlight.hover();
}

const mps = (v: number): number => v * TICK_HZ;
const horiz = (): number => mps(Math.hypot(droneState.velocity.x, droneState.velocity.z));

beforeEach(() => {
  flags.physics = 'arcade';
  simTime.tick = 0;
  resetDroneState();
});

describe('真實物理：力的平衡', () => {
  it('懸停油門：四顆馬達的推力 = 重量，10 秒內高度不變（離地夠高，沒有地面效應）', () => {
    hoverAt(10);
    real(idle, 600);
    expect(Math.abs(droneState.position.y - 10)).toBeLessThan(0.01);
    expect(Math.abs(RealFlight.netLift())).toBeLessThan(0.01);
  });

  it('馬達全關：自由落體，第一 tick 速度增加約 g·dt', () => {
    hoverAt(20);
    RealFlight.cut();
    real(idle, 1);
    expect(mps(droneState.velocity.y) * TICK_HZ).toBeCloseTo(-RealFlight.G, 1);
    real(idle, 300);
    expect(droneState.isGrounded).toBe(true);
  });

  it('馬達有轉速延遲：油門一下推滿，推力約 0.02 秒後才追上大半', () => {
    hoverAt(10);
    realFlight.throttle = 1;
    real(null, 1); // 1/60 秒
    const after = realFlight.thrust;
    expect(after).toBeGreaterThan(RealFlight.HOVER);
    expect(after).toBeLessThan(0.85);
    real(null, 6);
    expect(realFlight.thrust).toBeGreaterThan(0.95);
  });

  it('地上：油門推上去經過懸停會卡一下；地面效應讓離地油門比懸停低一點', () => {
    real(stick({ lift: 1 }), 30); // 油門約 33%
    expect(droneState.isGrounded).toBe(true);
    real(stick({ lift: 1 }), 15);
    expect(realFlight.throttle).toBe(RealFlight.HOVER);
    // 懸停油門貼地：地面效應約 +10%，已經會離地
    real(stick({ lift: 1 }), RealFlight.DETENT_TICKS);
    expect(realFlight.throttle).toBe(RealFlight.HOVER);
    expect(droneState.isFlying).toBe(true);
    // 離地以後地面效應消失、推力 = 重量：帶著離地時的速度滑上去，被阻力慢慢停住，不會一直升
    real(idle, 400);
    expect(droneState.position.y).toBeGreaterThan(HOME_POSITION.y + 0.3);
    expect(droneState.position.y).toBeLessThan(HOME_POSITION.y + 2.5);
    expect(Math.abs(mps(droneState.velocity.y))).toBeLessThan(0.15);
  });

  it('地面效應：貼地約 +10%，離地 1 公尺幾乎沒有', () => {
    expect(RealFlight.groundEffect(HOME_POSITION.y)).toBeGreaterThan(1.08);
    expect(RealFlight.groundEffect(HOME_POSITION.y)).toBeLessThan(1.12);
    expect(RealFlight.groundEffect(HOME_POSITION.y + 1)).toBeLessThan(1.003);
  });

  it('放開油門桿：油門停在原處（不像簡易物理彈回懸停）', () => {
    hoverAt(5);
    real(stick({ lift: 1 }), 30);
    const t = realFlight.throttle;
    real(idle, 60);
    expect(realFlight.throttle).toBe(t);
    expect(droneState.velocity.y).toBeGreaterThan(0);
  });
});

describe('真實物理：姿態（Angle 自穩）與四顆馬達', () => {
  it('前推：後面兩顆馬達先加速把機頭壓下，約 0.12 秒追上目標傾角、不過衝', () => {
    hoverAt(15);
    real(stick({ forward: 1 }), 2);
    expect(realFlight.m2 + realFlight.m3).toBeGreaterThan(realFlight.m0 + realFlight.m1);
    const trace: number[] = [];
    for (let i = 0; i < 60; i++) {
      real(stick({ forward: 1 }));
      trace.push(realFlight.pitch);
    }
    const t63 = trace.findIndex((x) => x > 0.63 * RealFlight.MAX_TILT);
    expect(t63).toBeGreaterThanOrEqual(3);
    expect(t63).toBeLessThanOrEqual(9);
    expect(Math.max(...trace)).toBeLessThan(RealFlight.MAX_TILT * 1.05);
    expect(realFlight.pitch).toBeCloseTo(RealFlight.MAX_TILT, 2);
    expect(droneState.velocity.z).toBeLessThan(0); // 機頭朝 -Z
  });

  it('放開回平；速度慢慢滑停而不是馬上停', () => {
    hoverAt(15);
    real(stick({ forward: 1 }), 60);
    const v0 = horiz();
    real(idle, 30);
    expect(Math.abs(realFlight.pitch)).toBeLessThan(0.02);
    expect(horiz()).toBeGreaterThan(v0 * 0.5);
    expect(horiz()).toBeLessThan(v0);
  });

  it('斜推：傾角合起來不超過最大傾角', () => {
    hoverAt(15);
    real(stick({ forward: 1, right: 1 }), 120);
    expect(RealFlight.tilt()).toBeCloseTo(RealFlight.MAX_TILT, 2);
    expect(realFlight.roll).toBeGreaterThan(0);
  });

  it('傾斜時往上的推力變少：只給懸停油門往前飛會掉高度', () => {
    hoverAt(15);
    real(stick({ forward: 1 }), 120);
    expect(droneState.position.y).toBeLessThan(15);
  });

  it('偏航有轉動慣量：0.5 秒內轉到目標角速度，放開後再轉一點點就停', () => {
    hoverAt(10);
    real(stick({ yawDelta: 0.04 }), 30);
    expect(realFlight.yawRate).toBeGreaterThan(0.04 * TICK_HZ * 0.9);
    const yaw0 = droneState.yaw;
    real(idle, 30);
    expect(droneState.yaw).toBeGreaterThan(yaw0);
    expect(Math.abs(realFlight.yawRate)).toBeLessThan(0.1);
  });

  it('各種反應設定（足球新手到專業）都穩定、不振盪', () => {
    for (const gain of [0.04, 0.1, 0.13, 0.16, 0.22]) {
      const tune: RealFlightTuning = { ...RealFlight.LEVEL, attitudeGain: gain, levelGain: gain, maxTilt: 0.73 };
      hoverAt(15);
      let peak = 0;
      for (let i = 0; i < 90; i++) {
        real(stick({ forward: 1 }), 1, tune);
        peak = Math.max(peak, realFlight.pitch);
      }
      expect(peak, `gain ${gain}`).toBeLessThan(0.73 * 1.08);
      real(idle, 90, tune);
      expect(Math.abs(realFlight.pitch), `gain ${gain}`).toBeLessThan(0.01);
      expect(Math.abs(realFlight.pitchRate), `gain ${gain}`).toBeLessThan(0.05);
    }
  });
});

describe('真實物理：槳流（下沉穿過自己的下洗氣流）', () => {
  it('掉得快再補油門：推力變小、機身會抖；往旁邊飛就甩開', () => {
    expect(RealFlight.washLevel(1, 0, RealFlight.G)).toBe(0); // 慢慢降沒事
    const peak = RealFlight.washLevel(RealFlight.WASH_INDUCED * 1.2, 0, RealFlight.G);
    expect(peak).toBeCloseTo(1, 6);
    expect(RealFlight.washLevel(RealFlight.WASH_INDUCED * 1.2, 4, RealFlight.G)).toBeLessThan(0.2);

    hoverAt(25);
    realFlight.throttle = 0.1;
    real(null, 50);
    expect(mps(droneState.velocity.y)).toBeLessThan(-3);
    realFlight.throttle = 0.7;
    let shake = 0;
    for (let i = 0; i < 40; i++) {
      real(null, 1);
      shake = Math.max(shake, Math.abs(realFlight.pitch), Math.abs(realFlight.roll));
    }
    expect(shake).toBeGreaterThan(0.005);
    expect(shake).toBeLessThan(0.15);
  });

  it('沒有槳流時完全不抖', () => {
    hoverAt(15);
    let shake = 0;
    for (let i = 0; i < 120; i++) {
      real(idle, 1);
      shake = Math.max(shake, Math.abs(realFlight.pitch), Math.abs(realFlight.roll));
    }
    expect(shake).toBe(0);
  });

  it('抖動噪聲是 tick 編號的純函數：平均接近 0、同一點每次都一樣', () => {
    let sum = 0;
    for (let s = 0; s < 20000; s++) sum += RealFlight.washNoise(s, s % 4);
    expect(Math.abs(sum / 20000)).toBeLessThan(0.05);
    expect(RealFlight.washNoise(12345, 2)).toBe(RealFlight.washNoise(12345, 2));
    expect(RealFlight.washNoise(12345, 2)).not.toBe(RealFlight.washNoise(12345, 3));
  });
});

describe('真實物理：極速、急停、切換、確定性', () => {
  it('極速：任何方向、滿油門滿傾角都慢於簡易物理（排行榜不會因切換變快）', () => {
    resetDroneState();
    droneState.position.y = 15;
    droneState.isGrounded = false;
    droneState.isFlying = true;
    for (let i = 0; i < 600; i++) {
      applyManualControls(stick({ forward: 1 }));
      integrate();
    }
    const arcade = horiz();
    expect(arcade).toBeGreaterThan(8);

    hoverAt(29);
    let top = 0;
    for (let i = 0; i < 900; i++) {
      real(stick({ lift: droneState.position.y < 25 ? 1 : -1, forward: 1, right: 1 }), 1);
      top = Math.max(top, horiz());
    }
    expect(top).toBeLessThan(arcade);
    expect(top).toBeGreaterThan(6);
  });

  it('大亂鬥的鬼：同一架飛機阻力變小，極速 × 1.5', () => {
    const topOf = (tune: RealFlightTuning): number => {
      hoverAt(20);
      for (let i = 0; i < 900; i++) {
        realFlight.throttle = RealFlight.HOVER / Math.cos(RealFlight.tilt());
        real(stick({ forward: 1 }), 1, tune);
      }
      return horiz();
    };
    const runner = topOf(RealFlight.LEVEL);
    const ghost = topOf(RealFlight.faster(RealFlight.LEVEL, 1.5));
    expect(ghost / runner).toBeCloseTo(1.5, 1);
    expect(RealFlight.faster(RealFlight.LEVEL, 1)).toBe(RealFlight.LEVEL);
  });

  it('急停：原地懸住不受重力；推桿恢復從懸停接手', () => {
    hoverAt(5);
    RealFlight.cut();
    droneState.frozen = true;
    real(idle, 60);
    expect(droneState.position.y).toBe(5);
    real(stick({ forward: 1 }), 1);
    expect(droneState.frozen).toBe(false);
    expect(realFlight.throttle).toBe(RealFlight.HOVER);
  });

  it('切換：空中切進真實物理從懸停接手；地上切進油門為 0', () => {
    resetDroneState();
    droneState.isGrounded = false;
    droneState.isFlying = true;
    droneState.position.y = 3;
    setFlightPhysics('real');
    expect(realFlight.throttle).toBe(RealFlight.HOVER);
    expect(realFlight.m0).toBe(RealFlight.HOVER);
    setFlightPhysics('arcade');
    expect(droneState.attitudePitch).toBeNull();
    resetDroneState();
    setFlightPhysics('real');
    expect(realFlight.throttle).toBe(0);
  });

  it('重落地發撞擊事件（m/s），輕輕落地不發；落地後姿態擺平', () => {
    const hits: number[] = [];
    const off = bus.on('impact', ({ speed, surface }) => surface === 'floor' && hits.push(speed));
    hoverAt(6);
    RealFlight.cut();
    real(idle, 200);
    expect(hits.length).toBe(1);
    expect(hits[0]).toBeGreaterThan(5);
    expect(realFlight.pitch).toBe(0);
    hoverAt(0.45);
    realFlight.throttle = 0.4;
    real(idle, 200);
    expect(hits.length).toBe(1);
    off();
  });

  it('同一串輸入重跑兩次：每個位元都一樣（含槳流噪聲）', () => {
    const run = (): number[] => {
      simTime.tick = 777;
      hoverAt(25);
      const out: number[] = [];
      const script: Array<[ControlFrame | null, number]> = [
        [stick({ forward: 1, yawDelta: 0.03 }), 40],
        [null, 1],
        [stick({ lift: -1, right: -1 }), 70],
        [stick({ lift: 1 }), 50],
        [idle, 60],
      ];
      for (const [f, n] of script) {
        for (let i = 0; i < n; i++) {
          real(f, 1);
          out.push(droneState.position.x, droneState.position.y, droneState.position.z, droneState.yaw);
        }
      }
      return out;
    };
    const a = run();
    const b = run();
    expect(b).toEqual(a);
  });
});
