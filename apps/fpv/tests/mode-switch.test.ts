import { describe, expect, it } from 'vitest';
import { DEFAULT_SWITCH_MODES, validateProfile, type Profile } from '../src/input/profile';
import { RadioControls } from '../src/input/radio-controls';
import { switchPosition } from '../src/input/to-control-frame';
import type { RawSample } from '../src/input/types';

/** 搖桿在 axis 0–3、axis 4 是 arm、axis 5 是三段開關（校正時沒撥過）。 */
const cal = (index: number) => ({ index, min: -1, center: 0, max: 1, inverted: false });
const base: Profile = {
  version: 1, deviceId: 'radio', deadzone: 0,
  axisRanges: Array.from({ length: 7 }, (_, i) => (i === 5 ? { min: 0, center: 0, max: 0 } : { min: -1, center: 0, max: 1 })),
  channels: { throttle: cal(0), yaw: cal(1), pitch: cal(2), roll: cal(3) },
  arm: { kind: 'axis', index: 4, threshold: 0.5, onAbove: true },
};
const withSwitch = (index = 5, modes = [...DEFAULT_SWITCH_MODES] as Profile['modeSwitch'] extends infer M ? M extends { modes: infer X } ? X : never : never): Profile => ({ ...base, modeSwitch: { index, modes } });
const raw = (sw: number, extra: Partial<RawSample> = {}): RawSample => ({ t: 1, deviceId: 'radio', axes: [0, 0, 0, 0, -1, sw, 0], buttons: [], ...extra });

describe('CREAFLY：飛控模式開關', () => {
  it('只能指派在不是搖桿、也沒被 arm／暫停／重來用掉的軸上，模式要是認得的', () => {
    expect(validateProfile(withSwitch())).toMatchObject({ modeSwitch: { index: 5 } });
    expect(validateProfile(withSwitch(2))).toBe('modeSwitch uses a stick axis');
    expect(validateProfile(withSwitch(4))).toBe('modeSwitch uses the same input as arm');
    expect(typeof validateProfile({ ...base, modeSwitch: { index: 5, modes: ['angle', 'acro'] } })).toBe('string');
    expect(typeof validateProfile({ ...base, modeSwitch: { index: 5, modes: ['angle', 'warp', 'acro'] } })).toBe('string');
    expect(validateProfile(base)).toEqual(base); // 沒指派也合法
  });

  it('三段：−1／0／1 分到下／中／上；校正時撥過的話照那段行程切三等分', () => {
    const p = withSwitch();
    expect([-1, -0.5, 0, 0.3, 1].map((v) => switchPosition(raw(v), p.modeSwitch!, p))).toEqual([0, 0, 1, 1, 2]);
    const ranged = { ...p, axisRanges: p.axisRanges.map((r, i) => (i === 5 ? { min: 0, center: 0, max: 1 } : r)) };
    expect([0, 0.5, 1].map((v) => switchPosition(raw(v), p.modeSwitch!, ranged))).toEqual([0, 1, 2]);
  });

  it('一開始就說目前在哪段，之後只在換段時切；換設定檔或斷線後重新說一次', () => {
    const c = new RadioControls();
    const p = withSwitch();
    expect(c.update(raw(-1), p).mode).toBe('angle');
    expect(c.update(raw(-1), p).mode).toBeNull();
    expect(c.update(raw(0), p).mode).toBe('horizon');
    expect(c.update(raw(1), p).mode).toBe('acro');
    expect(c.update(raw(1), p).mode).toBeNull();
    c.update(null, p);
    expect(c.update(raw(1), p).mode).toBe('acro');
    expect(c.update(raw(1), base).mode).toBeNull(); // 取消指派：不再切
  });
});
