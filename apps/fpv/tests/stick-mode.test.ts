import { describe, expect, it } from 'vitest';
import { setLang } from '../src/i18n/i18n';
import { stickOf } from '../src/input/stick-mode';
import { stepPrompt } from '../src/input/wizard';
import { stickHints } from '../src/ui/stick-hints';
import { stickPoints } from '../src/ui/stick-model';
import type { ControlFrame } from '../src/input/types';

const frame = (o: Partial<ControlFrame>): ControlFrame => ({ t: 0, roll: 0, pitch: 0, yaw: 0, throttle: 0, arm: true, mode: 'acro', ...o });

describe('stick modes', () => {
  it('Mode 1 (Japan): throttle and roll on the right; Mode 2 (US): throttle and yaw on the left; Mode 3 (China): throttle and yaw on the right', () => {
    expect([stickOf(1, 'throttle'), stickOf(1, 'roll'), stickOf(1, 'pitch'), stickOf(1, 'yaw')]).toEqual(['right', 'right', 'left', 'left']);
    expect([stickOf(2, 'throttle'), stickOf(2, 'yaw'), stickOf(2, 'pitch'), stickOf(2, 'roll')]).toEqual(['left', 'left', 'right', 'right']);
    expect([stickOf(3, 'throttle'), stickOf(3, 'yaw'), stickOf(3, 'pitch'), stickOf(3, 'roll')]).toEqual(['right', 'right', 'left', 'left']);
  });

  it('full throttle is drawn at the top of the throttle stick, pitch up at the top of the pitch stick', () => {
    expect(stickPoints(frame({ throttle: 1 }), 1).right.top).toBe(0);
    expect(stickPoints(frame({ throttle: 1 }), 2).left.top).toBe(0);
    expect(stickPoints(frame({ pitch: 1, roll: 1 }), 3).left).toEqual({ left: 100, top: 0 });
    expect(stickPoints(frame({ yaw: -1 }), 3).right.left).toBe(0);
  });

  it('phase hints go to the hand that has the throttle and the trick axis', () => {
    setLang('zh-TW');
    const flip = { throttle: '收油', stick: 'Pitch 往後拉', axis: 'pitch' as const };
    expect(stickHints(2, flip)).toEqual({ left: '收油', right: 'Pitch 往後拉' });
    expect(stickHints(1, flip)).toEqual({ left: 'Pitch 往後拉', right: '收油' });
    const yaw = { throttle: '維持懸停油門', stick: 'Yaw 往左推到底', axis: 'yaw' as const };
    expect(stickHints(2, yaw)).toEqual({ left: '維持懸停油門；Yaw 往左推到底', right: '置中' });
    expect(stickHints(3, yaw)).toEqual({ left: '置中', right: '維持懸停油門；Yaw 往左推到底' });
  });

  it('the calibration names the stick of each function', () => {
    setLang('zh-TW');
    expect(stepPrompt('throttle', 2)).toContain('（左桿）');
    expect(stepPrompt('throttle', 1)).toContain('（右桿）');
    expect(stepPrompt('roll', 3)).toContain('（左桿）');
    expect(stepPrompt('arm', 1)).not.toContain('{stick}');
  });
});
