// 程式模式：cf_* Action API + 程式執行器。
// 指令產生 motion plan（起點/終點/時長/easing），由 60Hz 物理 tick 推進（tickProgram），
// 完成才 resolve Promise —— 與 legacy 的 rAF tween 對外行為等價，但狀態流單一。
// 真實物理：motion plan 推的是參考姿態 programPose，飛控（realFlight.track）追著飛；
// 指令要等飛機真的到位、停穩（或多等 4 秒）才算完成，像真機執行航點。
import { DEG2RAD, randomInt } from '@creafly/shared';
import {
  droneState,
  HOME_POSITION,
  flags,
  forwardVec,
  rightVec,
  simNowMs,
  type Vec3,
  CEILING_Y,
} from './droneState';
import { rng } from './rng';
import { RealFlight, type TrackRef } from './realFlight';
import { easeInOut } from './physics';
import { resetMission, checkProgramCompletion, levelState } from './level';
import { inkPenDown, inkPenUp, inkSetColor, inkRandomColor } from './pen';
import { bus, toast, sound, stateHud } from './events';
import { buildCreaflyMotionApi, notifyMotionStop, registerSimMotionRuntime } from './execution/mode';
import { recordAction } from './recordingSession';
import { GameSession } from './session';

export const programState = {
  running: false,
  abort: false,
  /** 換關／離場中斷：不要再跳「已中斷」toast，也不要拿殘留的程式去判定新關過關 */
  quiet: false,
  /**
   * cf_elapsed / cf_timerReset 的基準（模擬時間 ms，見 droneState.simNowMs）。
   * G-04：程式流程控制（forever/every/elapsed 條件）必須跟著模擬 tick 走
   * 才能確定性重演；暫停時 tick 不前進 → elapsed 自然凍結。
   */
  startTime: 0,
};

const ABORT_MSG = '使用者中斷';

// =============================================================================
// Motion plan（由物理 tick 推進，不在 rAF 另開 tween 迴圈）
// =============================================================================
interface MotionPlan {
  elapsed: number;
  duration: number;
  /** e = eased 進度 0→1 */
  apply: (e: number) => void;
  eased: boolean;
  /** 真實物理：參考軌跡跑完後還要等什麼。pose = 停在參考點；ground = 碰到地；none = 不等 */
  settle: 'pose' | 'ground' | 'none';
  resolve: () => void;
  reject: (e: Error) => void;
}

/** 真實物理時指令推的參考姿態（飛控追它）。簡易物理不用，直接動 droneState。 */
export const programPose: TrackRef = { position: { x: 0, y: 0, z: 0 }, yaw: 0 };
/** 參考軌跡跑完後，最多再等飛機這麼久（被障礙擋住也不會卡死） */
const SETTLE_TIMEOUT_MS = 4000;

function realMode(): boolean {
  return flags.physics === 'real';
}

/** 參考姿態對齊飛機目前的位置（程式開始、在地上待命、切進程式模式） */
export function syncProgramPose(): void {
  programPose.position.x = droneState.position.x;
  programPose.position.y = droneState.position.y;
  programPose.position.z = droneState.position.z;
  programPose.yaw = droneState.yaw;
  RealFlight.resetTrack();
}

/** 指令要改的姿態：簡易物理 = 飛機本身；真實物理 = 參考姿態 */
function commanded(): { position: Vec3; yaw: number } {
  return realMode() ? programPose : droneState;
}

let activePlan: MotionPlan | null = null;
/** 換關中斷後，舊程式的 then/catch 不得再收掉新一輪執行 */
let programGen = 0;

function startPlan(
  duration: number,
  apply: (e: number) => void,
  eased = true,
  settle: MotionPlan['settle'] = 'pose',
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    activePlan = { elapsed: 0, duration, apply, eased, settle, resolve, reject };
  });
}

/** 可中斷 sleep（同樣由 tick 推進） */
function sleep(ms: number): Promise<void> {
  return startPlan(ms, () => undefined, false, 'none');
}

/** 真實物理：這個計畫的飛機到位了沒 */
function planSettled(plan: MotionPlan): boolean {
  if (!realMode() || plan.settle === 'none') return true;
  if (plan.elapsed - plan.duration > SETTLE_TIMEOUT_MS) return true;
  if (plan.settle === 'ground') return droneState.isGrounded;
  return RealFlight.settled(programPose);
}

/** 每個物理 tick 呼叫：推進當前 motion plan */
export function tickProgram(dtMs: number): void {
  if (!activePlan) return;
  if (programState.abort) {
    const plan = activePlan;
    activePlan = null;
    plan.reject(new Error(ABORT_MSG));
    return;
  }
  activePlan.elapsed += dtMs;
  const t = Math.min(activePlan.elapsed / activePlan.duration, 1);
  activePlan.apply(activePlan.eased ? easeInOut(t) : t);
  if (t >= 1 && planSettled(activePlan)) {
    const plan = activePlan;
    activePlan = null;
    plan.resolve();
  }
}

/** 生成碼的迴圈積木（cf_forever / cf_every）每輪呼叫：中斷時立即 throw 跳出 */
export function ensureRunning(): void {
  if (!programState.running) throw new Error('程式未執行');
  if (programState.abort) throw new Error(ABORT_MSG);
}

const lerpVec = (out: Vec3, a: Vec3, b: Vec3, t: number): void => {
  out.x = a.x + (b.x - a.x) * t;
  out.y = a.y + (b.y - a.y) * t;
  out.z = a.z + (b.z - a.z) * t;
};

// =============================================================================
// cf_* Action API（Blockly 積木的執行介面 — 語意與 legacy §8 完全相同）
// =============================================================================
export async function cf_takeoff(height = 8): Promise<void> {
  ensureRunning();
  const pose = commanded();
  const from = pose.position.y;
  // 目標高度夾在 [1.5, CEILING_Y]（物理層另有天花板保護，這裡先夾讓 motion plan 不會空等）
  const to = Math.min(Math.max(height, 1.5), CEILING_Y);
  // 真實物理：推力上來才離地（飛控處理），不直接改狀態
  if (!realMode()) {
    droneState.isGrounded = false;
    droneState.isFlying = true;
  }
  stateHud('起飛中...');
  await startPlan(1500, (e) => (pose.position.y = from + (to - from) * e));
  // 繪圖關卡：起飛即自動下筆（學生不放 🖊️下筆 也能畫；抬筆/下筆積木仍可調整）
  if (levelState.current?.draw) inkPenDown();
  stateHud('飛行中');
}

export async function cf_land(): Promise<void> {
  ensureRunning();
  stateHud('降落中...');
  const pose = commanded();
  const from = pose.position.y;
  // 真實物理：參考點放到地板下一點，飛機才會真的碰到地；碰到才算降落完成
  const to = realMode() ? HOME_POSITION.y - 0.3 : HOME_POSITION.y;
  await startPlan(1500, (e) => (pose.position.y = from + (to - from) * e), true, 'ground');
  droneState.velocity.x = droneState.velocity.y = droneState.velocity.z = 0;
  droneState.isFlying = false;
  droneState.isGrounded = true;
  if (realMode()) {
    droneState.position.y = HOME_POSITION.y;
    RealFlight.cut();
    syncProgramPose();
  }
  stateHud('已降落');
}

/** 機頭方向水平位移（distance 可為負 = 後退） */
async function moveHorizontal(dir: Vec3, distance: number, label: string): Promise<void> {
  ensureRunning();
  const pose = commanded();
  const start: Vec3 = { ...pose.position };
  const target: Vec3 = {
    x: start.x + dir.x * distance,
    y: start.y + dir.y * distance,
    z: start.z + dir.z * distance,
  };
  stateHud(label);
  const duration = Math.max(300, Math.abs(distance) * 500);
  await startPlan(duration, (e) => lerpVec(pose.position, start, target, e));
  stateHud('飛行中');
}

// 方向照「指令的機頭」：真實物理時是參考姿態的機頭（飛機本身可能還在轉、差一兩度）
export async function cf_forward(distance = 2): Promise<void> {
  return moveHorizontal(forwardVec(commanded().yaw), distance, `前進 ${distance}m`);
}

export async function cf_backward(distance = 2): Promise<void> {
  return moveHorizontal(forwardVec(commanded().yaw), -Math.abs(distance), `後退 ${distance}m`);
}

export async function cf_left(distance = 2): Promise<void> {
  return moveHorizontal(rightVec(commanded().yaw), -Math.abs(distance), `左飛 ${distance}m`);
}

export async function cf_right(distance = 2): Promise<void> {
  return moveHorizontal(rightVec(commanded().yaw), Math.abs(distance), `右飛 ${distance}m`);
}

export async function cf_up(distance = 1): Promise<void> {
  ensureRunning();
  const pose = commanded();
  const start: Vec3 = { ...pose.position };
  // 目標夾在 [地面, 天花板]（迴圈積木連續上升也不會飛到雲上）
  const targetY = Math.min(Math.max(start.y + distance, HOME_POSITION.y), CEILING_Y);
  const target: Vec3 = { x: start.x, y: targetY, z: start.z };
  if (!realMode()) {
    droneState.isGrounded = false;
    droneState.isFlying = true;
  }
  stateHud(distance >= 0 ? `上升 ${distance}m` : `下降 ${-distance}m`);
  const duration = Math.max(250, Math.abs(distance) * 600);
  // 真實物理降到地面高度：碰到地就算完成（不會為了「停在 0.4 m」一直等）
  const settle = realMode() && targetY <= HOME_POSITION.y + 0.05 ? 'ground' : 'pose';
  await startPlan(duration, (e) => lerpVec(pose.position, start, target, e), true, settle);
  stateHud('飛行中');
}

export async function cf_down(distance = 1): Promise<void> {
  return cf_up(-Math.abs(distance));
}

export async function cf_hover(seconds = 1): Promise<void> {
  ensureRunning();
  stateHud(`懸停 ${seconds}s`);
  await sleep(seconds * 1000);
  stateHud('飛行中');
}

export async function cf_wait(seconds = 1): Promise<void> {
  return cf_hover(seconds);
}

export async function cf_rotateClockwise(angle = 90): Promise<void> {
  ensureRunning();
  const pose = commanded();
  const from = pose.yaw;
  const to = from - angle * DEG2RAD; // 順時針 = yaw 負方向（從上方看）
  stateHud(`順時針 ${angle}°`);
  await startPlan(800, (e) => (pose.yaw = from + (to - from) * e));
  stateHud('飛行中');
}

export async function cf_rotateCounterClockwise(angle = 90): Promise<void> {
  ensureRunning();
  const pose = commanded();
  const from = pose.yaw;
  const to = from + angle * DEG2RAD;
  stateHud(`逆時針 ${angle}°`);
  await startPlan(800, (e) => (pose.yaw = from + (to - from) * e));
  stateHud('飛行中');
}

// 畫畫教室：畫筆動作（只在 draw 關卡有意義；非 draw 關卡呼叫不影響飛行）
export function cf_penDown(): void {
  ensureRunning();
  inkPenDown();
  stateHud('🖊️ 下筆');
}

export function cf_penUp(): void {
  ensureRunning();
  inkPenUp();
  stateHud('✋ 抬筆');
}

export function cf_penColor(c: string): void {
  ensureRunning();
  inkSetColor(c);
  stateHud('🎨 換色');
}

export function cf_penRandom(): void {
  ensureRunning();
  inkRandomColor();
  stateHud('🎲 隨機換色');
}

/** 從程式開始到現在的秒數（模擬時間；可用於「if elapsed > 5」條件） */
export function cf_elapsed(): number {
  if (!programState.startTime) return 0;
  return (simNowMs() - programState.startTime) / 1000;
}

export function cf_timerReset(): void {
  programState.startTime = simNowMs();
  stateHud('⏱ 計時器重設');
}

/** 隨機整數 A~B（含頭尾），A > B 自動對調（可播種 PRNG — 回放可重現） */
export function cf_random(a: number, b: number): number {
  return randomInt(Number(a), Number(b), rng);
}

export function cf_log(msg: unknown): void {
  console.log('[CREAFLY]', msg);
}

/** 注入給生成碼的 API 物件（也掛在 window.CREAFLY 方便 debug） */
export const CREAFLY_API = {
  takeoff: cf_takeoff,
  land: cf_land,
  hover: cf_hover,
  wait: cf_wait,
  forward: cf_forward,
  backward: cf_backward,
  left: cf_left,
  right: cf_right,
  up: cf_up,
  down: cf_down,
  rotateClockwise: cf_rotateClockwise,
  rotateCounterClockwise: cf_rotateCounterClockwise,
  penDown: cf_penDown,
  penUp: cf_penUp,
  penColor: cf_penColor,
  penRandom: cf_penRandom,
  elapsed: cf_elapsed,
  timerReset: cf_timerReset,
  random: cf_random,
  log: cf_log,
  ensureRunning,
};

// =============================================================================
// 程式執行（new Function + 顯式 API 注入；不用 eval）
// =============================================================================
export function runProgram(code: string): void {
  if (flags.dispatchHold) {
    toast('老師已派送，請在這一關等待', 'warning');
    return;
  }
  if (programState.running) return;
  const gen = ++programGen;

  resetMission();
  syncProgramPose();
  // 程式模式可能沒按過關卡的「開始」（intro 直接切程式模式）→ 補上關卡計時基準，
  // 否則 checkProgramCompletion 用 levelElapsedMs() 會回 0 秒成績；armed 一併補
  // （tickLevel 的圈圈判定在未 armed 時不跑）。同時發 level-timing-started：
  // 伺服器防作弊觀察起點校正 + 輸入錄製開始（否則這條路徑完全沒有錄製）
  levelState.armed = true;
  if (levelState.startTime === 0) {
    levelState.startTime = Date.now();
    if (levelState.current) bus.emit('level-timing-started', { levelId: levelState.current.id });
  }
  recordAction({ a: 'run', code });
  programState.running = true;
  programState.abort = false;
  programState.quiet = false;
  programState.startTime = simNowMs();
  flags.programRunning = true;
  bus.emit('program-running', { running: true });

  const motionApi = buildCreaflyMotionApi();
  const injectedApi = { ...CREAFLY_API, ...motionApi };

  let promise: Promise<void>;
  try {
    // 生成碼只看得到顯式注入的 CREAFLY API，包成 async IIFE 執行
    const fn = new Function(
      'CREAFLY',
      `"use strict";\nreturn (async () => {\n${code}\n})();`,
    ) as (api: typeof CREAFLY_API) => Promise<void>;
    promise = fn(injectedApi);
  } catch (e) {
    toast(`編譯失敗：${e instanceof Error ? e.message : String(e)}`, 'error');
    finishProgram();
    return;
  }

  promise
    .then(() => {
      if (gen !== programGen) return;
      // 換關時已安靜中斷：不得用新關的狀態判定過關
      if (programState.abort || programState.quiet) {
        finishProgram();
        return;
      }
      const r = checkProgramCompletion();
      if (r.passed) {
        const msg = r.allRings
          ? `🎉 完成！穿過 ${r.totalRings} 個圈，用時 ${(r.elapsedMs / 1000).toFixed(1)}s`
          : `🎉 完成！過關用時 ${(r.elapsedMs / 1000).toFixed(1)}s`;
        toast(msg, 'success');
        sound('complete');
      } else if (r.totalRings > 0) {
        toast(`程式結束，但只穿過 ${r.ringsCollected} 個圈`);
      } else {
        toast('程式執行結束');
      }
      finishProgram();
    })
    .catch((e: unknown) => {
      if (gen !== programGen) return;
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== ABORT_MSG) {
        toast(`執行錯誤：${msg}`, 'error');
        console.error(e);
      } else if (!programState.quiet) {
        toast('已中斷');
      }
      programState.quiet = false;
      finishProgram();
    });
}

export function stopProgram(): void {
  if (!programState.running) return;
  recordAction({ a: 'stop' });
  programState.abort = true;
  notifyMotionStop();
}

/** 換關／離場：立刻拆掉 motion plan，不寫錄製、不跳中斷 toast */
function abortProgramSilently(): void {
  if (!programState.running && !activePlan) return;
  programGen++;
  programState.quiet = true;
  programState.abort = true;
  notifyMotionStop();
  programState.running = false;
  flags.programRunning = false;
  const plan = activePlan;
  activePlan = null;
  plan?.reject(new Error(ABORT_MSG));
  bus.emit('program-running', { running: false });
}

GameSession.onExit('level', abortProgramSilently);

function finishProgram(): void {
  programState.running = false;
  flags.programRunning = false;
  activePlan = null;
  bus.emit('program-running', { running: false });
}

// =============================================================================
// 模式切換（手動 ↔ 程式）
// =============================================================================
export function setMode(mode: 'manual' | 'program'): void {
  if (flags.mode === mode) return;
  recordAction({ a: 'mode', mode });
  if (programState.running) {
    toast('⏳ 程式執行中，無法切換模式', 'error');
    return;
  }
  flags.mode = mode;
  // 真實物理切進程式模式：從目前位置守住（停在空中就懸停）
  if (mode === 'program') syncProgramPose();
  bus.emit('mode-changed', { mode });
}

registerSimMotionRuntime({
  isConnected: () => true,
  takeoff: cf_takeoff,
  land: cf_land,
  hover: cf_hover,
  wait: cf_wait,
  forward: cf_forward,
  backward: cf_backward,
  left: cf_left,
  right: cf_right,
  up: cf_up,
  down: cf_down,
  rotateClockwise: cf_rotateClockwise,
  rotateCounterClockwise: cf_rotateCounterClockwise,
});
