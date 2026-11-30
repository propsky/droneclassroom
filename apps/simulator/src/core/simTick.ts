// 模擬單 tick — 主迴圈（main.ts）、伺服器重播（replayRunner）與測試共用同一份邏輯，
// 線上與重播不會各自演化而分歧。
import { droneState, flags, isManualLocked, TICK_MS } from './droneState';
import { FlightReview } from './flightReview';
import {
  applyManualControls,
  applyRealControls,
  integrate,
  integrateReal,
  realPhysicsOn,
  floorProtect,
  resolveObstacleCollisions,
  tickAutopilot,
  tickAutopilotReal,
  type ControlFrame,
} from './physics';
import { resyncLevelPose, tickLevel } from './level';
import { inkPenUp, tickPen } from './pen';
import { CrashRewind } from './crashRewind';
import { RealFlight, type RealFlightTuning } from './realFlight';
import { programPose, programState, syncProgramPose, tickProgram } from './program';
import { beginRecordedTick, endRecordedTick } from './recordingSession';

/**
 * 飛行物理（程式 motion plan / 自動駕駛 / 手動推力 + 積分）+ 靜態障礙碰撞 — 所有模式共用。
 * realTune：開了真實物理時用的參數（一般關卡 RealFlight.LEVEL、足球依手感檔、大亂鬥依角色）。
 * null = 這個呼叫端固定簡易物理。
 */
export function tickFlightPhysics(
  controlFrame: ControlFrame,
  thrustScale = 1,
  realTune: RealFlightTuning | null = null,
): void {
  if (flags.dispatchHold) {
    // 等待進場：速度歸零、程式也不推進，人停在目前關卡。
    droneState.velocity.x = 0;
    droneState.velocity.y = 0;
    droneState.velocity.z = 0;
    return;
  }
  // 墜毀中：停在撞到的地方，時間到自動倒回（core/crashRewind.ts）
  if (CrashRewind.tick()) return;
  const real = !!realTune && realPhysicsOn();
  if (real && (programState.running || flags.mode === 'program') && !droneState.returning) {
    // 程式模式＋真實物理：motion plan 推的是參考軌跡，飛控追著飛（會落後、會晃一下才停）。
    // 沒在跑程式時守住最後的位置（停在空中就懸停，不會慢慢掉）。
    if (!programState.running && droneState.isGrounded) syncProgramPose();
    tickProgram(TICK_MS);
    RealFlight.track(programPose, realTune);
    integrateReal(realTune);
  } else if (programState.running) {
    // 程式模式：位置由 motion plan 推進，只做地板保護
    tickProgram(TICK_MS);
    floorProtect();
  } else {
    if (droneState.returning) {
      if (real) tickAutopilotReal(TICK_MS, realTune);
      else {
        tickAutopilot(TICK_MS);
        integrate();
      }
    } else if (real) {
      applyRealControls(isManualLocked() ? null : controlFrame, realTune);
      integrateReal(realTune);
    } else {
      if (!isManualLocked()) applyManualControls(controlFrame, thrustScale);
      integrate();
    }
  }
  // 實心方塊 AABB 碰撞（兩種模式都要；大亂鬥掩體也走這裡）
  resolveObstacleCollisions();
  // 墜毀倒回用的路徑記錄（每 6 tick 一點）
  CrashRewind.sample();
}

export interface LevelSimTickOpts {
  nowMs: number;
  controlFrame: ControlFrame;
}

/** 一般關卡路徑的固定 tick（不含大亂鬥 / 足球 / 練習） */
export function tickLevelSimulation(opts: LevelSimTickOpts): void {
  tickFlightPhysics(opts.controlFrame, 1, RealFlight.LEVEL);
  // 回顧只吃本 tick 結束後的狀態。足球 / 大亂鬥不走這裡，也不寫進 hash。
  FlightReview.tick({
    position: droneState.position,
    velocity: droneState.velocity,
    isFlying: droneState.isFlying,
  });
  // 墜毀中不判定（摔在地上不算「落地」）。剛倒回：重新取樣上一點，瞬移那一段不算穿圈、不畫線
  if (CrashRewind.justRewound) {
    resyncLevelPose();
    inkPenUp();
    return;
  }
  if (CrashRewind.active() || CrashRewind.imminent()) return;
  // 關卡判定（圈 / zone / 氣球 / faceYaw / duration）
  tickLevel(opts.nowMs);
  // 畫畫教室：墨水取樣（程式 tween 與手動飛行共用同一條路徑）
  tickPen(opts.nowMs);
}

/** 主迴圈一般關卡 tick：模擬 + 輸入錄製（重播端只跑 tickLevelSimulation、自行累積 hash） */
export function tickRecordedLevel(nowMs: number, controlFrame: ControlFrame): void {
  beginRecordedTick(controlFrame);
  tickLevelSimulation({ nowMs, controlFrame });
  endRecordedTick();
}
