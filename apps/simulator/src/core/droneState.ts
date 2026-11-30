// 無人機物理狀態 — 單一真相來源（框架無關純 TS）。
// 座標系：右手系、機頭朝 -Z、yaw 正向 = 左轉（與 legacy Three.js 版一致）。
// G-04：模擬路徑上的 sin/cos/hypot 一律走 detmath（跨引擎 bit 一致）。
import { detSin, detCos, detHypot2, detHypot3, type FlightPhysics, type RecordedRealFlight } from '@creafly/shared';
import { FlightReview } from './flightReview';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const vec3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const copyVec3 = (dst: Vec3, src: Vec3): Vec3 => {
  dst.x = src.x;
  dst.y = src.y;
  dst.z = src.z;
  return dst;
};
export const lenVec3 = (v: Vec3): number => detHypot3(v.x, v.y, v.z);
export const distVec3 = (a: Vec3, b: Vec3): number =>
  detHypot3(a.x - b.x, a.y - b.y, a.z - b.z);
export { detHypot2, detHypot3 };

/** 機頭方向（yaw 弧度 → 單位向量；yaw=0 時朝 -Z） */
export function forwardVec(yaw: number): Vec3 {
  return { x: -detSin(yaw), y: 0, z: -detCos(yaw) };
}

/** 機身右方（yaw=0 時朝 +X） */
export function rightVec(yaw: number): Vec3 {
  return { x: detCos(yaw), y: 0, z: -detSin(yaw) };
}

// ---- 手感常數（legacy per-frame 值，本版定義為 per-tick @60Hz，數值原封沿用） ----
export const THRUST = 0.012;       // 水平推力（每 tick 速度增量）
export const MANUAL_LIFT = 0.015;  // 垂直推力
export const DRAG = 0.92;          // 每 tick 空氣阻力
export const YAW_KEY_RATE = 0.03;  // 方向鍵每 tick 旋轉（弧度）
export const YAW_STICK_RATE = 0.04; // 搖桿滿舵每 tick 旋轉（弧度）
export const DRONE_RADIUS = 0.6;   // 碰撞球半徑（略大於機身，避免視覺穿模）
/** 飛行高度上限（m）：教學關卡最高要求 3–5m，30m 給足自由又不至於飛到雲上失去所有參照
 *  （測試者回報：無上限時按住上升幾秒即 80m+，機身在天空背景中失去辨識、必須降回才能繼續） */
export const CEILING_Y = 30;
export const TICK_HZ = 60;
export const TICK_MS = 1000 / TICK_HZ;

export const HOME_POSITION: Readonly<Vec3> = Object.freeze({ x: 0, y: 0.4, z: 0 });

// ---- 模擬時間（G-04 確定性）----
// 判定與程式計時一律由「tick 計數 × TICK_MS」推導，不讀牆鐘 —— 同一份輸入
// 序列在任何機器重演，時間軸 bit 相同。牆鐘只留給 UI 顯示與成績（wall-clock
// 語意，見 level.ts levelElapsedMs）。
export const simTime = { tick: 0 };

/** 目前模擬時間（毫秒；= 已執行 tick 數 × TICK_MS） */
export function simNowMs(): number {
  return simTime.tick * TICK_MS;
}

/** 主迴圈每個 fixed tick 呼叫一次（回放 harness 亦同） */
export function advanceSimTick(): void {
  simTime.tick++;
}

export interface DroneState {
  position: Vec3;
  velocity: Vec3;
  /** 邏輯朝向（弧度；正向 = 左轉）。視覺傾斜只作用於模型、不動這裡。 */
  yaw: number;
  propellerRotation: number;
  isFlying: boolean;
  isGrounded: boolean;
  /** 緊急停止凍結中（任何輸入解凍） */
  frozen: boolean;
  /** 一鍵回家 / 自動降落中（鎖手動輸入） */
  returning: boolean;
  /**
   * 足球手感姿態（弧度）。正 pitch = 機頭下壓。
   * null = 視覺改由速度推算（關卡／大亂鬥）。不進重播 hash。
   */
  attitudePitch: number | null;
  attitudeRoll: number | null;
  /** 本 tick 以較大下降速度撞地。足球讀完即清，不進重播 hash。 */
  hardLanding: boolean;
}

/**
 * 真實物理（core/realFlight.ts）的內部狀態。簡易物理不讀不寫。
 * 不進 hash，但會影響之後的位置：錄製起點要帶（InputRecordingV2.initial.real）。
 */
export type RealFlightState = Required<RecordedRealFlight>;

export const realFlight: RealFlightState = {
  throttle: 0,
  thrust: 0,
  pitch: 0,
  roll: 0,
  detent: 0,
  pitchRate: 0,
  rollRate: 0,
  yawRate: 0,
  m0: 0,
  m1: 0,
  m2: 0,
  m3: 0,
  iPitch: 0,
  iRoll: 0,
  iVz: 0,
  holdOn: 0,
  holdY: 0,
};

/** 油門與馬達歸零、傾角回正、角速度歸零（在地上、重置、自動降落結束） */
export function resetRealFlight(): void {
  for (const key of Object.keys(realFlight) as (keyof RealFlightState)[]) realFlight[key] = 0;
}

/** 錄製起點帶的真實物理狀態補成完整一份（舊錄製沒有的欄位 = 0） */
export function loadRealFlight(src: RecordedRealFlight): void {
  resetRealFlight();
  for (const key of Object.keys(realFlight) as (keyof RealFlightState)[]) {
    const n = src[key];
    if (typeof n === 'number') realFlight[key] = n;
  }
}

export const droneState: DroneState = {
  position: vec3(HOME_POSITION.x, HOME_POSITION.y, HOME_POSITION.z),
  velocity: vec3(),
  yaw: 0,
  propellerRotation: 0,
  isFlying: false,
  isGrounded: true,
  frozen: false,
  returning: false,
  attitudePitch: null,
  attitudeRoll: null,
  hardLanding: false,
};

const resetHooks: (() => void)[] = [];

/** 放回起飛墊時一起清掉的狀態（墜毀倒回的路徑記錄等；註冊端在 core 內） */
export function onDroneReset(fn: () => void): void {
  resetHooks.push(fn);
}

/** 把 drone 放回起飛墊（不含關卡任務狀態；那由 level.resetMission 處理） */
export function resetDroneState(): void {
  copyVec3(droneState.position, HOME_POSITION);
  droneState.velocity.x = droneState.velocity.y = droneState.velocity.z = 0;
  droneState.yaw = 0;
  droneState.isFlying = false;
  droneState.isGrounded = true;
  droneState.frozen = false;
  droneState.returning = false;
  droneState.attitudePitch = null;
  droneState.attitudeRoll = null;
  droneState.hardLanding = false;
  resetRealFlight();
  // 本趟回顧跟這次飛行一起清掉。數字不在 droneState 上，也不進重播 hash。
  FlightReview.reset();
  for (const fn of resetHooks) fn();
}

// ---- 共享旗標（core 各模組共用，避免循環 import） ----
export type Mode = 'manual' | 'program';

export const flags = {
  mode: 'manual' as Mode,
  /** Blockly 程式執行中（鎖手動輸入與模式切換） */
  programRunning: false,
  /** 3-2-1 倒數中（鎖操控、不判定過關） */
  countdownActive: false,
  /** 暫停中（主迴圈不 tick、計時凍結；多人賽局中不可暫停） */
  paused: false,
  /**
   * 多人模式鎖操控（大亂鬥倒數中 / 鬼抓人暈眩中）。
   * 由 multiplayer/arena.ts 每 tick 更新 — core 不 import multiplayer，避免反向依賴。
   */
  multiplayerLock: false,
  /** 老師已派送、還在原關卡等待。不能飛，直到進場或取消。 */
  dispatchHold: false,
  /** 手動飛行用哪種物理（只作用在一般關卡；足球、大亂鬥一律簡易）。切換走 physics.setFlightPhysics */
  physics: 'arcade' as FlightPhysics,
};

/** 手動輸入是否被鎖定（程式模式 / 程式執行中 / 倒數中 / 暫停中 / 回家中 / 多人鎖定 / 派送等待） */
export function isManualLocked(): boolean {
  return (
    flags.programRunning ||
    flags.mode !== 'manual' ||
    flags.countdownActive ||
    flags.paused ||
    flags.multiplayerLock ||
    flags.dispatchHold ||
    droneState.returning
  );
}
