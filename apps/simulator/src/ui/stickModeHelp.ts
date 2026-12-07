// 操作說明卡（實體搖桿那張）依握法畫搖桿列。握法怎麼決定見 input/stickMode.ts 的 StickModePreference.forHelp。
// 只改說明文字，不碰飛行。HTML 預設寫的是 Mode 2，沒接搖桿、或 Mode 2 時內容和以前一樣。
import { bus } from '../core/events';
import { gamepadConfig } from '../input/calibration';
import { gamepadState } from '../input/gamepad';
import { bleState } from '../input/ble';
import { StickModePreference, type StickMode } from '../input/stickMode';

const DESC: Record<'yaw' | 'move' | 'pitch' | 'roll', string> = {
  yaw: '轉機頭',
  move: '前後左右',
  pitch: '前後',
  roll: '左右',
};

let shown: StickMode | null = null;

function kbd(text: string): HTMLElement {
  const keys = document.createElement('span');
  keys.className = 'help-keys';
  const k = document.createElement('kbd');
  k.textContent = text;
  keys.append(k);
  return keys;
}

/** 油門那列要分街機／真實物理兩種說法（CSS 依 body class 只顯示一種） */
function throttleDesc(): HTMLElement {
  const desc = document.createElement('span');
  desc.className = 'help-desc help-desc-key';
  const arcade = document.createElement('span');
  arcade.className = 'arcade-only';
  arcade.textContent = '上升 / 下降';
  const real = document.createElement('span');
  real.className = 'real-only';
  real.textContent = '加 / 減油門（放開會保持）';
  desc.append(arcade, real);
  return desc;
}

function render(mode: StickMode): void {
  const host = document.getElementById('help-gamepad-sticks');
  if (!host || shown === mode) return;
  shown = mode;
  host.dataset.mode = String(mode);
  host.replaceChildren();
  for (const row of StickModePreference.helpRows(mode)) {
    host.append(kbd(row.key));
    if (row.fn === 'throttle') {
      host.append(throttleDesc());
    } else {
      const desc = document.createElement('span');
      desc.className = 'help-desc';
      desc.textContent = DESC[row.fn];
      host.append(desc);
    }
  }
}

export function refreshStickModeHelp(): void {
  render(
    StickModePreference.forHelp({
      gamepad: gamepadState.connected,
      ble: bleState.connected,
      axes: gamepadConfig.axes,
      preferred: StickModePreference.get(),
    }),
  );
}

export function initStickModeHelp(): void {
  refreshStickModeHelp();
  bus.on('pad-connection', () => refreshStickModeHelp());
  bus.on('calib-ended', () => refreshStickModeHelp());
}
