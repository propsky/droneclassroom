import { describe, expect, it } from 'vitest';
import { CalibrationPromptPolicy } from '../src/ui/calibration-prompt';
import type { InputSnapshot } from '../src/input/input-controller';

type View = Pick<InputSnapshot, 'connection' | 'selected' | 'wizard'>;
const at = (connection: InputSnapshot['connection'], selected: string | null = 'radio-a'): View => ({ connection, selected, wizard: null });

describe('asking to calibrate a radio', () => {
  it('asks when a radio sends input but has no calibration — not when calibrated, calibrating or unplugged', () => {
    const p = new CalibrationPromptPolicy();
    expect(p.ask(at('Connected'), false)).toBe('radio-a');
    expect(p.ask(at('Ready'), false)).toBeNull();
    expect(p.ask(at('Calibrating'), false)).toBeNull();
    expect(p.ask({ ...at('Connected'), wizard: {} as View['wizard'] }, false)).toBeNull();
    expect(p.ask(at('Disconnected'), false)).toBeNull();
  });

  it('waits while another dialog is open', () => {
    const p = new CalibrationPromptPolicy();
    expect(p.ask(at('Connected'), true)).toBeNull();
    expect(p.ask(at('Connected'), false)).toBe('radio-a');
  });

  it('once answered, stays quiet for that radio (even after a cancelled calibration); another radio is asked', () => {
    const p = new CalibrationPromptPolicy();
    p.answer('radio-a');
    expect(p.ask(at('Connected'), false)).toBeNull();
    expect(p.ask(at('Calibrating'), false)).toBeNull();
    expect(p.ask(at('Connected'), false)).toBeNull(); // the wizard was cancelled
    expect(p.ask(at('Connected', 'radio-b'), false)).toBe('radio-b');
  });

  it('unplugging and plugging the radio back in asks again', () => {
    const p = new CalibrationPromptPolicy();
    p.answer('radio-a');
    p.ask(at('Disconnected'), false);
    expect(p.ask(at('Connected'), false)).toBe('radio-a');
  });
});
