// 真實物理在各模式：程式模式、一鍵回家、自動降落改成「飛控追參考軌跡」。
// 走與 main.ts 相同的 tickRecordedLevel，程式的 async 指令鏈在畫面之間排空微任務。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { LevelDef } from '@creafly/shared';
import { advanceSimTick, droneState, flags, HOME_POSITION, realFlight, simNowMs, simTime, TICK_HZ } from './droneState';
import { applyLoadLevel, levelState } from './level';
import { autoLand, goHome, padTakeoff, setFlightPhysics, type ControlFrame } from './physics';
import { programState, runProgram, setMode, stopProgram } from './program';
import { tickRecordedLevel } from './simTick';
import { RealFlight } from './realFlight';

const ch1 = JSON.parse(readFileSync(join(__dirname, '../../public/levels/chapter1.json'), 'utf-8'));
const levels: LevelDef[] = Array.isArray(ch1) ? ch1 : ch1.levels;
const idle: ControlFrame = { lift: 0, forward: 0, right: 0, yawDelta: 0, wantsTakeoff: false, anyInput: false };
const drain = (): Promise<void> => new Promise((r) => setImmediate(r));

async function tick(n: number, onTick?: () => void): Promise<void> {
  for (let i = 0; i < n; i++) {
    advanceSimTick();
    tickRecordedLevel(simNowMs(), idle);
    onTick?.();
    await drain();
  }
}

async function runUntilDone(code: string, onTick?: () => void): Promise<number> {
  runProgram(code);
  let t = 0;
  while (programState.running && t < 6000) {
    await tick(1, onTick);
    t++;
  }
  expect(programState.running).toBe(false);
  return t;
}

const speed = (): number => Math.hypot(droneState.velocity.x, droneState.velocity.y, droneState.velocity.z) * TICK_HZ;

beforeEach(async () => {
  if (programState.running) {
    stopProgram();
    await tick(5);
  }
  setMode('manual');
  flags.physics = 'arcade';
  flags.countdownActive = false;
  flags.paused = false;
  levelState.levels = levels;
  simTime.tick = 500;
  applyLoadLevel('1-2');
});

describe('程式模式＋真實物理', () => {
  const square =
    'await CREAFLY.takeoff(3); for (let i = 0; i < 4; i++) { await CREAFLY.forward(4); await CREAFLY.rotateClockwise(90); } await CREAFLY.land();';

  it('畫正方形：飛控追著飛，會稍微衝過頭但回得到原點並降落', async () => {
    setFlightPhysics('real');
    setMode('program');
    let maxY = 0;
    let minZ = 0;
    const ticks = await runUntilDone(square, () => {
      maxY = Math.max(maxY, droneState.position.y);
      minZ = Math.min(minZ, droneState.position.z);
    });
    expect(droneState.isGrounded).toBe(true);
    expect(Math.hypot(droneState.position.x, droneState.position.z)).toBeLessThan(0.05);
    // 起飛到 3 m 會衝過一點，但不超過 12%
    expect(maxY).toBeGreaterThan(3);
    expect(maxY).toBeLessThan(3 * 1.12);
    // 第一邊往 -Z 飛 4 m：衝過頭不到 0.4 m
    expect(minZ).toBeLessThan(-4);
    expect(minZ).toBeGreaterThan(-4.4);
    expect(droneState.yaw).toBeCloseTo(-2 * Math.PI, 1);
    // 要等飛機真的到位才下一步：比簡易物理慢，但不會慢太多
    expect(ticks / TICK_HZ).toBeGreaterThan(14);
    expect(ticks / TICK_HZ).toBeLessThan(26);
    expect(realFlight.throttle).toBe(0);
  });

  it('簡易物理不受影響：指令直接移動飛機，正方形剛好閉合、用時照舊', async () => {
    setMode('program');
    const ticks = await runUntilDone(square);
    expect(droneState.position.x).toBeCloseTo(0, 9);
    expect(droneState.position.z).toBeCloseTo(0, 9);
    expect(droneState.position.y).toBe(HOME_POSITION.y);
    expect(ticks / TICK_HZ).toBeCloseTo(14.2, 0);
  });

  it('程式中途停止：飛機停在空中懸停，不會掉下來', async () => {
    setFlightPhysics('real');
    setMode('program');
    runProgram('await CREAFLY.takeoff(4); await CREAFLY.forward(6);');
    await tick(150);
    stopProgram();
    await tick(10);
    expect(programState.running).toBe(false);
    await tick(120);
    const y = droneState.position.y;
    const p = { ...droneState.position };
    await tick(180);
    expect(droneState.isFlying).toBe(true);
    expect(Math.abs(droneState.position.y - y)).toBeLessThan(0.05);
    expect(Math.hypot(droneState.position.x - p.x, droneState.position.z - p.z)).toBeLessThan(0.1);
    expect(speed()).toBeLessThan(0.1);
  });

  it('空中切進程式模式：從目前位置守住', async () => {
    setFlightPhysics('real');
    await tick(1, () => undefined);
    padTakeoff();
    await tick(120);
    expect(droneState.isFlying).toBe(true);
    setMode('program');
    const y = droneState.position.y;
    await tick(240);
    expect(Math.abs(droneState.position.y - y)).toBeLessThan(0.15);
    expect(speed()).toBeLessThan(0.15);
  });
});

describe('一鍵回家、自動降落＋真實物理', () => {
  it('回家：飛控飛回起飛墊並降落（帶慣性，不是瞬間停住）', async () => {
    setFlightPhysics('real');
    padTakeoff();
    await tick(90);
    const before = { ...droneState.position };
    expect(before.y).toBeGreaterThan(HOME_POSITION.y + 0.5);
    droneState.position.x = 6;
    droneState.position.z = -4;
    goHome();
    expect(droneState.returning).toBe(true);
    let t = 0;
    while (droneState.returning && t < 900) {
      await tick(1);
      t++;
    }
    expect(droneState.returning).toBe(false);
    expect(droneState.isGrounded).toBe(true);
    expect(Math.hypot(droneState.position.x, droneState.position.z)).toBeLessThan(0.3);
    expect(t / TICK_HZ).toBeGreaterThan(3); // 參考軌跡 3 秒，真機會再多一點
    expect(realFlight.throttle).toBe(0);
  });

  it('降落在別處再按回家：先升到 1 m 飛回去再降', async () => {
    setFlightPhysics('real');
    droneState.position.x = 5;
    goHome();
    let t = 0;
    let maxY = 0;
    while (droneState.returning && t < 900) {
      await tick(1);
      maxY = Math.max(maxY, droneState.position.y);
      t++;
    }
    expect(maxY).toBeGreaterThan(HOME_POSITION.y + 0.7);
    expect(droneState.isGrounded).toBe(true);
    expect(Math.abs(droneState.position.x)).toBeLessThan(0.3);
  });

  it('自動降落：原地垂直降下，落地才算完成', async () => {
    setFlightPhysics('real');
    padTakeoff();
    await tick(150);
    const p = { ...droneState.position };
    autoLand();
    let t = 0;
    while (droneState.returning && t < 600) {
      await tick(1);
      t++;
    }
    expect(droneState.isGrounded).toBe(true);
    expect(Math.hypot(droneState.position.x - p.x, droneState.position.z - p.z)).toBeLessThan(0.15);
    expect(RealFlight.tilt()).toBe(0);
  });
});
