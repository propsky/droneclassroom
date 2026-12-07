import { describe, expect, it } from 'vitest';
import { PauseSwitch, type PauseBinding } from './pauseSwitch';

const axisAt = (index: number, value: number, len = 8) => {
  const axes = new Array<number>(len).fill(-1);
  axes[index] = value;
  return { connected: true, axes, buttons: new Array<boolean>(16).fill(false) };
};
const button = (index: number, on: boolean) => {
  const buttons = new Array<boolean>(16).fill(false);
  buttons[index] = on;
  return { connected: true, axes: [0, 0, 0, 0], buttons };
};

describe('PauseSwitch 開關（軸）', () => {
  const sw: PauseBinding = { kind: 'axis', index: 5, at: 0, above: true };

  it('撥過去＝暫停、撥回來＝繼續；停在同一邊不重複觸發', () => {
    const s = new PauseSwitch();
    expect(s.next(sw, axisAt(5, -1))).toBeNull();
    expect(s.next(sw, axisAt(5, -1))).toBeNull();
    expect(s.next(sw, axisAt(5, 1))).toBe('pause');
    expect(s.next(sw, axisAt(5, 1))).toBeNull();
    expect(s.next(sw, axisAt(5, -1))).toBe('resume');
  });

  it('剛接上就在暫停那邊：不觸發，要先撥回來再撥過去', () => {
    const s = new PauseSwitch();
    expect(s.next(sw, axisAt(5, 1))).toBeNull();
    expect(s.next(sw, axisAt(5, -1))).toBe('resume');
    expect(s.next(sw, axisAt(5, 1))).toBe('pause');
  });

  it('門檻附近的雜訊不來回觸發', () => {
    const s = new PauseSwitch();
    s.next(sw, axisAt(5, -1));
    expect(s.next(sw, axisAt(5, 0.04))).toBeNull();
    expect(s.next(sw, axisAt(5, -0.04))).toBeNull();
    expect(s.next(sw, axisAt(5, 0.06))).toBe('pause');
    expect(s.next(sw, axisAt(5, 0.01))).toBeNull();
    expect(s.next(sw, axisAt(5, -0.06))).toBe('resume');
  });

  it('反向（above = false）：數值變小那邊是暫停', () => {
    const s = new PauseSwitch();
    const flipped = PauseSwitch.flipped(sw);
    expect(flipped).toEqual({ kind: 'axis', index: 5, at: 0, above: false });
    s.next(flipped, axisAt(5, 1));
    expect(s.next(flipped, axisAt(5, -1))).toBe('pause');
  });

  it('斷線、沒設定、換設定都重新起算；讀不到那根軸不觸發', () => {
    const s = new PauseSwitch();
    s.next(sw, axisAt(5, -1));
    expect(s.next(sw, { connected: false, axes: [], buttons: [] })).toBeNull();
    expect(s.next(sw, axisAt(5, 1))).toBeNull();
    s.next(null, axisAt(5, -1));
    expect(s.next(sw, axisAt(5, 1))).toBeNull();
    const other: PauseBinding = { kind: 'axis', index: 6, at: 0, above: true };
    expect(s.next(other, axisAt(6, 1))).toBeNull();
    expect(s.next({ kind: 'axis', index: 9, at: 0, above: true }, axisAt(5, 1))).toBeNull();
    const nan = axisAt(5, Number.NaN);
    expect(s.next(sw, nan)).toBeNull();
  });

  it('校正中 reset 後，結束時的位置只當起點', () => {
    const s = new PauseSwitch();
    s.next(sw, axisAt(5, -1));
    s.reset();
    expect(s.next(sw, axisAt(5, 1))).toBeNull();
  });

  it('fromAxisMove：門檻在兩個位置中間', () => {
    expect(PauseSwitch.fromAxisMove(4, -1, 1)).toEqual({ kind: 'axis', index: 4, at: 0, above: true });
    expect(PauseSwitch.fromAxisMove(4, 1, 0)).toEqual({ kind: 'axis', index: 4, at: 0.5, above: false });
    expect(PauseSwitch.describe({ kind: 'axis', index: 4, at: 0, above: true })).toBe('裝置軸 5（CH5）');
    expect(PauseSwitch.describe({ kind: 'button', index: 6 })).toBe('按鈕 6');
  });
});

describe('PauseSwitch 按鈕', () => {
  const btn: PauseBinding = { kind: 'button', index: 6 };

  it('按下那一下切換，放開不做事', () => {
    const s = new PauseSwitch();
    expect(s.next(btn, button(6, false))).toBeNull();
    expect(s.next(btn, button(6, true))).toBe('toggle');
    expect(s.next(btn, button(6, true))).toBeNull();
    expect(s.next(btn, button(6, false))).toBeNull();
    expect(s.next(btn, button(6, true))).toBe('toggle');
  });

  it('接上時按著不算一次', () => {
    const s = new PauseSwitch();
    expect(s.next(btn, button(6, true))).toBeNull();
    expect(s.next(btn, button(6, false))).toBeNull();
    expect(s.next(btn, button(6, true))).toBe('toggle');
  });
});

describe('PauseSwitch.decide', () => {
  it('暫停只在可暫停且還沒暫停時；繼續只在暫停中', () => {
    expect(PauseSwitch.decide('pause', { paused: false, pausable: true })).toBe('pause');
    expect(PauseSwitch.decide('pause', { paused: false, pausable: false })).toBeNull();
    expect(PauseSwitch.decide('pause', { paused: true, pausable: true })).toBeNull();
    expect(PauseSwitch.decide('resume', { paused: true, pausable: true })).toBe('resume');
    expect(PauseSwitch.decide('resume', { paused: false, pausable: true })).toBeNull();
    expect(PauseSwitch.decide('toggle', { paused: false, pausable: true })).toBe('pause');
    expect(PauseSwitch.decide('toggle', { paused: true, pausable: false })).toBe('resume');
    expect(PauseSwitch.decide('toggle', { paused: false, pausable: false })).toBeNull();
  });
});
