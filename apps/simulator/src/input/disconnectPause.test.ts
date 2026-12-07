import { describe, expect, it } from 'vitest';
import { DisconnectPause, type PauseContext } from './disconnectPause';

describe('DisconnectPause.observe', () => {
  it('只有已連上再斷線才算', () => {
    const w = new DisconnectPause();
    expect(w.observe('gamepad', false)).toBe(false); // 從沒連過（例如藍牙連線失敗）
    expect(w.observe('gamepad', true)).toBe(false);
    expect(w.observe('gamepad', true)).toBe(false);
    expect(w.observe('gamepad', false)).toBe(true);
    expect(w.observe('gamepad', false)).toBe(false); // 重複的斷線事件
  });

  it('USB 和藍牙分開記', () => {
    const w = new DisconnectPause();
    w.observe('ble', true);
    expect(w.observe('gamepad', false)).toBe(false);
    expect(w.observe('ble', false)).toBe(true);
  });
});

describe('DisconnectPause.shouldPause', () => {
  const base: PauseContext = { mode: 'manual', programRunning: false, paused: false, pausable: true };

  it('單人手動關卡飛行中 → 暫停', () => {
    expect(DisconnectPause.shouldPause(base)).toBe(true);
  });

  it('程式模式、程式執行中、已暫停、不可暫停（多人賽局 / 倒數 / 沒開始）都不暫停', () => {
    expect(DisconnectPause.shouldPause({ ...base, mode: 'program' })).toBe(false);
    expect(DisconnectPause.shouldPause({ ...base, programRunning: true })).toBe(false);
    expect(DisconnectPause.shouldPause({ ...base, paused: true })).toBe(false);
    expect(DisconnectPause.shouldPause({ ...base, pausable: false })).toBe(false);
  });
});
