// G-04 確定性回放場景 — 純 core 驅動，零 DOM / 零 Node API，
// 可被瀏覽器、Node、jsc 以完全相同的方式執行。
// 場景涵蓋所有確定性關鍵路徑：
//   1. 手動物理（推力 / 阻力 / yaw 旋轉 → detSin/detCos）
//   2. 障礙 AABB 碰撞
//   3. 關卡判定（圈圈距離 detHypot、ring 浮動 detSin、faceYaw）
//   4. 程式模式（motion plan、async 指令鏈、cf_random 可播種 PRNG、
//      cf_elapsed 模擬時間條件、畫筆隨機色）
//   5. 真實物理：剛體四軸（馬達延遲、姿態迴路、地面效應、槳流雜湊噪聲、落地）
//   6. 真實物理的程式模式與一鍵回家（飛控追參考軌跡），強風（陣風雜湊噪聲）下
//   7. 真實物理撞牆墜毀 → 倒回（路徑記錄、定高輔助）
// 逐 tick 對無人機狀態 hash（FNV-1a 64，吃 Float64 位元），輸出最終 hash。
import type { LevelDef } from '@creafly/shared';
import {
  TICK_MS,
  advanceSimTick,
  droneState,
  realFlight,
  flags,
  resetDroneState,
  simNowMs,
  simTime,
} from '../src/core/droneState';
import {
  applyManualControls,
  applyRealControls,
  integrate,
  integrateReal,
  floorProtect,
  resolveObstacleCollisions,
  type ControlFrame,
} from '../src/core/physics';
import { levelState, bootstrapLevelForReplay, tickLevel } from '../src/core/level';
import { tickPen } from '../src/core/pen';
import { programState, runProgram, setMode, tickProgram } from '../src/core/program';
import { goHome, setFlightPhysics } from '../src/core/physics';
import { tickFlightPhysics } from '../src/core/simTick';
import { RealFlight } from '../src/core/realFlight';
import { RealOptions } from '../src/core/realOptions';
import { CrashRewind } from '../src/core/crashRewind';
import { DEFAULT_REAL_OPTIONS } from '@creafly/shared';
import { seedRng } from '../src/core/rng';
import { bus } from '../src/core/events';

import { FNV_OFFSET, hashDroneTick, hashToHex } from '../src/core/simHash';

// ---- 場景關卡（inline，不經 fetch）----
// 圈與障礙都放在腳本化飛行的實測路徑上（見 scriptedFrame）：
// 圈 1/2 在起飛後直線段、圈 3 在轉彎後段且要求 faceYaw 對準；
// 障礙立在直線段中央 → AABB 推出路徑（碰撞分支確實被 hash 覆蓋）。
const SCENARIO_LEVEL: LevelDef = {
  id: 'R-1',
  name: '確定性回放場景',
  intro: '',
  rings: [
    { x: 0, y: 22.9, z: -10.43 },
    { x: 0, y: 22.9, z: -25.43 },
    { x: -24.39, y: 22.9, z: -8.6, faceYaw: 137, faceTol: 40 },
  ],
  obstacles: [{ type: 'cube', solid: true, x: 0.4, y: 22.9, z: -30, size: 2 }],
};

/** 依 tick 索引產生腳本化手動輸入（確定性；模擬起飛 → 前進 → 轉彎 → 蛇行） */
function scriptedFrame(t: number): ControlFrame {
  const f: ControlFrame = {
    lift: 0,
    forward: 0,
    right: 0,
    yawDelta: 0,
    wantsTakeoff: false,
    anyInput: true,
  };
  if (t < 120) {
    f.lift = 1;
    f.wantsTakeoff = true;
  } else if (t < 400) {
    f.forward = 1;
  } else if (t < 520) {
    f.forward = 0.6;
    f.yawDelta = 0.02;
  } else if (t < 800) {
    f.forward = 1;
    f.right = t % 120 < 60 ? 0.5 : -0.5; // 蛇行（碰障礙 AABB）
  } else if (t < 900) {
    f.yawDelta = -0.03;
  } else {
    f.forward = 0.8;
    f.lift = t % 90 < 45 ? 0.4 : -0.4;
  }
  return f;
}

/** 真實物理段：油門推上起飛 → 斜前方傾斜加減油門 → 轉向 → 收油門摔下（含落地） */
function realFrame(t: number): ControlFrame {
  const f = scriptedFrame(t);
  // 起飛後照高度加減油門（輸入只由 tick 與狀態決定，仍是確定性的），在 6 m 上下飛
  if (t < 120) f.lift = t < 70 ? 1 : 0;
  else if (t >= 560 && t < 590) f.lift = -1; // 收油門往下掉
  else if (t >= 590 && t < 625) {
    f.lift = 1; // 再補油門：掉進自己的下洗氣流（槳流）
    f.forward = 0;
    f.right = 0;
  } else {
    // 照高度與爬升速度加減油門，守在 6 m 上下（輸入只由狀態決定，仍是確定性的）
    const vz = droneState.velocity.y * 60;
    let want = (6 - droneState.position.y) * 1.2;
    want = want > 1 ? 1 : want < -1 ? -1 : want;
    const target = RealFlight.HOVER * (1 + 0.5 * (want - vz)) * 1.08;
    f.lift = realFlight.throttle < target - 0.01 ? 1 : realFlight.throttle > target + 0.01 ? -1 : 0;
  }
  if (t >= 900) {
    f.lift = -1;
    f.forward = 0;
  }
  return f;
}

export interface ScenarioResult {
  manualHash: string;
  programHash: string;
  realHash: string;
  /** 真實物理段的最高高度與是否摔回地面（確認這段真的飛過、落過地） */
  realMaxY: number;
  realLanded: boolean;
  /** 真實物理段最嚴重的槳流（確認噪聲路徑真的跑過） */
  realWashMax: number;
  /** 真實物理的程式＋回家段 */
  realProgramHash: string;
  realProgramFinished: boolean;
  /** 墜毀段：撞到牆、而且倒回了 */
  realCrashed: boolean;
  realRewound: boolean;
  ticks: number;
  ringsCollected: number;
  programFinished: boolean;
  finalState: { x: number; y: number; z: number; yaw: number };
}

const MANUAL_TICKS = 1200; // 20 秒模擬
const PROGRAM_MAX_TICKS = 6000; // 程式段上限 100 秒模擬
const YIELDS_PER_TICK = 8; // 每 tick 固定讓出微任務次數（兩引擎相同策略 → 確定）

export async function runScenario(): Promise<ScenarioResult> {
  // ---- 全域狀態歸零（確定性初始條件）----
  simTime.tick = 0;
  seedRng(42);
  levelState.levels = [SCENARIO_LEVEL];
  bootstrapLevelForReplay(SCENARIO_LEVEL);
  flags.countdownActive = false;
  flags.paused = false;
  flags.mode = 'manual';
  resetDroneState();

  // ---- 手動段 ----
  let h = FNV_OFFSET;
  for (let t = 0; t < MANUAL_TICKS; t++) {
    advanceSimTick();
    applyManualControls(scriptedFrame(t));
    integrate();
    resolveObstacleCollisions();
    tickLevel(simNowMs());
    tickPen(simNowMs());
    h = hashDroneTick(h);
  }
  const manualHash = hashToHex(h);
  const ringsCollected = levelState.ringsCollected;

  // ---- 程式段（motion plan / async 鏈 / cf_random / cf_elapsed / 畫筆隨機色）----
  const code = [
    'await CREAFLY.takeoff(3);',
    'await CREAFLY.forward(CREAFLY.random(2, 5));',
    'await CREAFLY.rotateCounterClockwise(90);',
    'CREAFLY.penRandom();',
    'await CREAFLY.forward(2);',
    'CREAFLY.penRandom();',
    'await CREAFLY.rotateClockwise(CREAFLY.random(30, 60));',
    'if (CREAFLY.elapsed() > 0.5) { await CREAFLY.forward(1.5); }',
    'await CREAFLY.hover(0.3);',
    'await CREAFLY.up(CREAFLY.random(1, 2));',
    'await CREAFLY.land();',
  ].join('\n');

  let finished = false;
  const off = bus.on('program-running', ({ running }) => {
    if (!running) finished = true;
  });
  runProgram(code);

  h = FNV_OFFSET;
  let pt = 0;
  while (!finished && pt < PROGRAM_MAX_TICKS) {
    advanceSimTick();
    tickProgram(TICK_MS);
    floorProtect();
    resolveObstacleCollisions();
    tickLevel(simNowMs());
    tickPen(simNowMs());
    h = hashDroneTick(h);
    pt++;
    for (let y = 0; y < YIELDS_PER_TICK; y++) await Promise.resolve();
  }
  off();
  const programHash = hashToHex(h);

  // ---- 真實物理段（手動油門；墜毀另一段測，這段關掉）----
  resetDroneState();
  flags.physics = 'real';
  RealOptions.setUser({ ...DEFAULT_REAL_OPTIONS, crash: false });
  h = FNV_OFFSET;
  let realMaxY = 0;
  let realWashMax = 0;
  for (let t = 0; t < MANUAL_TICKS; t++) {
    advanceSimTick();
    // 900–960：手動被鎖（倒數等）的路徑
    applyRealControls(t >= 900 && t < 960 ? null : realFrame(t));
    integrateReal();
    realMaxY = Math.max(realMaxY, droneState.position.y);
    realWashMax = Math.max(realWashMax, RealFlight.lastWash);
    resolveObstacleCollisions();
    tickLevel(simNowMs());
    h = hashDroneTick(h);
  }
  const realHash = hashToHex(h);
  const realLanded = droneState.isGrounded;

  // ---- 真實物理的程式模式 → 一鍵回家（飛控追參考軌跡），吹強風 ----
  resetDroneState();
  RealOptions.setUser({ ...DEFAULT_REAL_OPTIONS, wind: 'strong' });
  setMode('program');
  let realFinished = false;
  const off2 = bus.on('program-running', ({ running }) => {
    if (!running) realFinished = true;
  });
  runProgram(
    'await CREAFLY.takeoff(4);\nawait CREAFLY.forward(3);\nawait CREAFLY.rotateClockwise(90);\nawait CREAFLY.forward(2);\nawait CREAFLY.hover(0.5);',
  );
  h = FNV_OFFSET;
  const idle: ControlFrame = { lift: 0, forward: 0, right: 0, yawDelta: 0, wantsTakeoff: false, anyInput: false };
  let rt = 0;
  while (!realFinished && rt < PROGRAM_MAX_TICKS) {
    advanceSimTick();
    tickFlightPhysics(idle, 1, RealFlight.LEVEL);
    h = hashDroneTick(h);
    rt++;
    for (let y = 0; y < YIELDS_PER_TICK; y++) await Promise.resolve();
  }
  off2();
  const realProgramFinished = realFinished && !programState.running;
  setMode('manual');
  goHome();
  for (let t = 0; t < 600 && droneState.returning; t++) {
    advanceSimTick();
    tickFlightPhysics(idle, 1, RealFlight.LEVEL);
    h = hashDroneTick(h);
  }

  // ---- 撞牆墜毀 → 倒回（定高輔助、沒有風）----
  setMode('manual');
  RealOptions.setUser({ ...DEFAULT_REAL_OPTIONS, altHold: true, wind: 'off' });
  resetDroneState();
  droneState.position.y = 22.9;
  droneState.position.z = -18;
  droneState.isGrounded = false;
  droneState.isFlying = true;
  RealFlight.hover();
  let realCrashed = false;
  let realRewound = false;
  const off3 = bus.on('crash', () => (realCrashed = true));
  const off4 = bus.on('rewind', () => (realRewound = true));
  const push: ControlFrame = { ...idle, forward: 1, anyInput: true };
  for (let t = 0; t < 420; t++) {
    advanceSimTick();
    tickFlightPhysics(realRewound ? idle : push, 1, RealFlight.LEVEL);
    h = hashDroneTick(h);
  }
  off3();
  off4();
  CrashRewind.reset();
  RealOptions.setUser({ ...DEFAULT_REAL_OPTIONS });
  const realProgramHash = hashToHex(h);
  setFlightPhysics('arcade');
  flags.physics = 'arcade';

  return {
    manualHash,
    programHash,
    realHash,
    realMaxY,
    realLanded,
    realWashMax,
    realProgramHash,
    realProgramFinished,
    realCrashed,
    realRewound,
    ticks: MANUAL_TICKS * 2 + pt,
    ringsCollected,
    programFinished: finished,
    finalState: {
      x: droneState.position.x,
      y: droneState.position.y,
      z: droneState.position.z,
      yaw: droneState.yaw,
    },
  };
}
