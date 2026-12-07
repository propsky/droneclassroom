// 輸入彙整：鍵盤 + 虛擬搖桿/BLE + 實體搖桿 疊加成一個 ControlFrame（語意軸），
// 每個物理 tick 由主迴圈取用。搖桿優先序：實體 Gamepad > BLE > 虛擬搖桿（互斥，不疊加）。
// 鍵盤可與搖桿並用（教室常見：鍵盤微調 + 手把主控）。
import type { ControlFrame } from '../core/physics';
import { autoLand, padTakeoff } from '../core/physics';
import { droneState, flags, YAW_KEY_RATE, YAW_STICK_RATE } from '../core/droneState';
import { resetMission } from '../core/level';
import { toast } from '../core/events';
import { keys, initKeyboard } from './keyboard';
import { virtualStick, initVirtualJoystick, isTouchDevice, touchJoysticksShouldShow } from './joystick';
import {
  initGamepad,
  pollGamepad,
  gamepadAxes,
  gamepadState,
  isButtonJustPressed,
  readGamepadSnapshot,
} from './gamepad';
import { gamepadConfig, initCalibration, tickCalibration, calibration } from './calibration';
import { initBle, bleAxes, bleState, bleButtonEdges, syncBleButtonSample } from './ble';
import { registerBleConnectedChecker } from '../core/execution/mode';
import { resolveStickSource, type StickAxes } from './padMath';
import { StickCurve } from './stickCurve';
import { YawExpoPreference } from './yawExpoPref';
import { YawKeyRamp } from './yawKeyRamp';
import { initDisconnectPause } from './disconnectPause';
import { PauseSwitch } from './pauseSwitch';
import { StickModePreference } from './stickMode';
import { isPausable, pauseGame, resumeGame } from '../core/pause';

export { isTouchDevice, touchJoysticksShouldShow };

/** 搖桿選單導覽（ui/padUi 於 init 時註冊；input 層不反向依賴 ui） */
export interface PadUiHooks {
  tick(): void;
  /** overlay 開啟時接管搖桿：飛行按鍵與推桿輸入暫停 */
  isCapturing(): boolean;
}

let padUi: PadUiHooks = { tick: () => undefined, isCapturing: () => false };

export function registerPadUi(hooks: PadUiHooks): void {
  padUi = hooks;
}

export function initInputs(opts: { toggleView: () => void }): void {
  YawExpoPreference.hydrate(YawExpoPreference.browserStore());
  StickModePreference.hydrate(StickModePreference.browserStore());
  initKeyboard(opts);
  initVirtualJoystick();
  initGamepad();
  initCalibration(() => readGamepadSnapshot());
  initBle();
  registerBleConnectedChecker(() => bleState.connected);
  initDisconnectPause();
}

function handlePadButtons(
  takeoff: boolean,
  land: boolean,
  reset: boolean,
  source: string,
): void {
  if (takeoff && padTakeoff()) {
    toast(`🛫 起飛（${source}）`, 'success');
  }
  if (land && droneState.isFlying) {
    autoLand();
    toast(`🛬 降落（${source}）`, 'success');
  }
  if (reset) {
    resetMission();
    toast(`已重置（${source}）`);
  }
}

const pauseSwitch = new PauseSwitch();
const START_BUTTON = 9;
const NO_PAD = { connected: false, axes: [], buttons: [] } as const;

/**
 * 通道對應設定的暫停開關／按鈕。暫停中也要讀（才能撥回來繼續），所以不受選單接管與 manualLocked 限制；
 * 能不能暫停交給 core/pause（多人賽、倒數中不會暫停）。
 */
function tickPauseSwitch(): void {
  const binding = gamepadState.connected ? gamepadConfig.pause : null;
  // START（按鈕 9）由 ui/padUi 處理；存檔被手改成 9 時不要再切一次，否則一按等於沒按
  const usable = binding && !(binding.kind === 'button' && binding.index === START_BUTTON) ? binding : null;
  const edge = pauseSwitch.next(usable, usable ? readGamepadSnapshot() : NO_PAD);
  if (!edge) return;
  const act = PauseSwitch.decide(edge, { paused: flags.paused, pausable: isPausable() });
  if (act === 'pause') pauseGame();
  else if (act === 'resume') resumeGame();
}

/** 每 tick：輪詢實體搖桿 + 校正精靈取樣 + 選單導覽 / 飛行按鍵 */
export function tickInputDevices(manualLocked: boolean): void {
  pollGamepad();
  tickCalibration();
  // 校正中也要跑選單層：它看到校正進行中會收起底部提示，避免蓋住精靈按鈕。
  padUi.tick();
  if (calibration.active) {
    // 校正時撥開關是在測試，不算；結束後以當下位置為起點
    pauseSwitch.reset();
    return;
  }
  tickPauseSwitch();
  const uiCapturing = padUi.isCapturing();

  if (!uiCapturing && !manualLocked) {
    if (gamepadState.connected) {
      handlePadButtons(
        isButtonJustPressed(gamepadConfig.buttonMap.takeoff),
        isButtonJustPressed(gamepadConfig.buttonMap.land),
        isButtonJustPressed(gamepadConfig.buttonMap.reset),
        '搖桿',
      );
    } else if (bleState.connected) {
      const edges = bleButtonEdges();
      handlePadButtons(edges.takeoff, edges.land, edges.reset, 'BLE');
    }
  }
  if (bleState.connected) syncBleButtonSample();
}

function activeStickAxes(): StickAxes {
  return resolveStickSource({
    calibrating: calibration.active,
    gamepadConnected: gamepadState.connected,
    gamepad: gamepadAxes(),
    ble: bleAxes(),
    virtual: virtualStick,
  });
}

function stickHasInput(s: StickAxes): boolean {
  return s.throttle !== 0 || s.yaw !== 0 || s.pitch !== 0 || s.roll !== 0;
}

const yawKeyRamp = new YawKeyRamp();

/** 彙整本 tick 的手動控制輸入 */
export function collectControlFrame(): ControlFrame {
  // 方向鍵轉向漸進：每 tick 都要推進（含下面提早返回的情況），放開才歸零
  const yawKey = yawKeyRamp.next((keys['arrowleft'] ? 1 : 0) - (keys['arrowright'] ? 1 : 0));
  const idle: ControlFrame = {
    lift: 0,
    forward: 0,
    right: 0,
    yawDelta: 0,
    wantsTakeoff: false,
    anyInput: false,
  };
  if (padUi.isCapturing()) return idle;
  if (keys[' ']) return idle;

  const stick = activeStickAxes();

  const frame: ControlFrame = {
    lift: 0,
    forward: 0,
    right: 0,
    yawDelta: 0,
    wantsTakeoff: false,
    anyInput: false,
  };

  if (keys['arrowup']) {
    frame.lift += 1;
    frame.wantsTakeoff = true;
  }
  if (keys['arrowdown']) frame.lift -= 1;
  if (keys['w']) frame.forward += 1;
  if (keys['s']) frame.forward -= 1;
  if (keys['a']) frame.right -= 1;
  if (keys['d']) frame.right += 1;
  frame.yawDelta += yawKey * YAW_KEY_RATE;

  // 校正若記下解鎖開關，飛行迴圈也不讀。鍵盤、虛擬搖桿、實體搖桿都維持開始 + 起飛。
  if (stick.throttle !== 0) {
    frame.lift += -stick.throttle;
    if (stick.throttle < -0.3) frame.wantsTakeoff = true;
  }
  if (stick.pitch !== 0) frame.forward += -stick.pitch;
  if (stick.roll !== 0) frame.right += stick.roll;
  // 偏航曲線在寫進 ControlFrame 之前套用。預設 expo 0 時 shapeYawStick 原樣返回，
  // 所以 yawDelta 與改動前的 -stick.yaw * YAW_STICK_RATE 相同。錄製存的是這個結果。
  const yawStick = StickCurve.shapeYawStick(stick.yaw, YawExpoPreference.get());
  if (yawStick !== 0) frame.yawDelta += -yawStick * YAW_STICK_RATE;

  frame.anyInput =
    !!(
      keys['w'] ||
      keys['a'] ||
      keys['s'] ||
      keys['d'] ||
      keys['arrowup'] ||
      keys['arrowdown'] ||
      keys['arrowleft'] ||
      keys['arrowright']
    ) ||
    (!calibration.active && stickHasInput(stick));

  return frame;
}

export function isPhysicalPadActive(): boolean {
  return gamepadState.connected || bleState.connected;
}
