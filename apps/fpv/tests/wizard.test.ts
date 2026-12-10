import { describe, expect, it } from 'vitest';
import { toControlFrame } from '../src/input/to-control-frame';
import { CalibrationWizard } from '../src/input/wizard';
import { Driver, REST, scrambledRadio, type Sticks } from './fake-radio';

function calibrated() {
  const wizard = new CalibrationWizard('test-radio');
  new Driver(wizard).calibrate();
  expect(wizard.step).toBe('confirm');
  const profile = wizard.profile();
  const frame = (s: Partial<Sticks>) => toControlFrame(scrambledRadio({ ...REST, ...s }, 0), profile);
  return { wizard, profile, frame };
}

describe('calibration wizard', () => {
  it('finds each channel on a scrambled, partly inverted radio', () => {
    const { profile } = calibrated();
    expect(profile.channels.pitch).toMatchObject({ index: 0, inverted: true });
    expect(profile.channels.throttle).toMatchObject({ index: 1, inverted: true });
    expect(profile.channels.yaw).toMatchObject({ index: 2, inverted: false });
    expect(profile.channels.roll).toMatchObject({ index: 3, inverted: false });
    expect(profile.arm).toMatchObject({ kind: 'axis', index: 4, onAbove: true });
  });

  it('reaches ±0.98 at the endpoints and throttle 0–1', () => {
    const { frame } = calibrated();
    for (const axis of ['yaw', 'pitch', 'roll'] as const) {
      expect(frame({ [axis]: 1 })[axis]).toBeGreaterThanOrEqual(0.98);
      expect(frame({ [axis]: -1 })[axis]).toBeLessThanOrEqual(-0.98);
    }
    expect(frame({ throttle: 0 }).throttle).toBeCloseTo(0, 5);
    expect(frame({ throttle: 1 }).throttle).toBeCloseTo(1, 5);
  });

  it('reads centred sticks within ±0.02 and in the right direction', () => {
    const { frame } = calibrated();
    const rest = frame({});
    for (const axis of ['yaw', 'pitch', 'roll'] as const) expect(Math.abs(rest[axis])).toBeLessThanOrEqual(0.02);
    expect(frame({ pitch: 0.5 }).pitch).toBeCloseTo(0.5, 1);
    expect(frame({ roll: -0.5 }).roll).toBeCloseTo(-0.5, 1);
    expect(frame({ arm: true }).arm).toBe(true);
    expect(frame({}).arm).toBe(false);
  });

  it('lets the arm step be skipped; the frame then takes the keyboard arm', () => {
    const wizard = new CalibrationWizard('test-radio');
    const driver = new Driver(wizard);
    for (const s of [{ throttle: 1 }, { throttle: 0 }, { yaw: 1 }, { yaw: -1 }, { pitch: 1 }, { pitch: -1 }, { roll: 1 }, { roll: -1 }]) driver.hold(s, 100);
    wizard.next();
    driver.hold({}, 600);
    wizard.next();
    for (const s of [{ throttle: 1 }, { yaw: 1 }, { pitch: 1 }, { roll: 1 }]) {
      driver.hold(s, 500);
      driver.hold({}, 50);
      wizard.next();
    }
    expect(wizard.step).toBe('arm');
    driver.hold({}, 100);
    expect(wizard.view().canAdvance).toBe(true);
    wizard.next();
    wizard.next();
    wizard.next();
    const profile = wizard.profile();
    expect(profile.arm).toBeUndefined();
    const raw = scrambledRadio({ ...REST, arm: true }, 0);
    expect(toControlFrame(raw, profile).arm).toBe(false);
    expect(toControlFrame(raw, profile, 0, true).arm).toBe(true);
  });

  it('does not advance before the step is satisfied', () => {
    const wizard = new CalibrationWizard('test-radio');
    const driver = new Driver(wizard);
    driver.hold({ throttle: 1 }, 100);
    wizard.next();
    expect(wizard.step).toBe('range');
  });

  it('waits for the sticks to be still before recording centre', () => {
    const wizard = new CalibrationWizard('test-radio');
    const driver = new Driver(wizard);
    for (const s of [{ throttle: 1 }, { yaw: 1 }, { pitch: 1 }, { roll: 1 }, { yaw: -1 }, { pitch: -1 }, { roll: -1 }, {}]) {
      driver.hold(s, 50);
    }
    wizard.next();
    for (let i = 0; i < 20; i++) driver.hold({ roll: i % 2 ? 0.1 : -0.1 }, 40);
    expect(wizard.view().canAdvance).toBe(false);
    driver.hold({}, 520);
    expect(wizard.view().canAdvance).toBe(true);
  });

  const atThrottleStep = () => {
    const wizard = new CalibrationWizard('test-radio');
    const driver = new Driver(wizard);
    for (const s of [{ throttle: 1 }, { yaw: 1 }, { pitch: 1 }, { roll: 1 }, { yaw: -1 }, { pitch: -1 }, { roll: -1 }, {}]) {
      driver.hold(s, 50);
    }
    wizard.next();
    driver.hold({}, 600);
    wizard.next();
    return { wizard, driver };
  };

  it('rejects a push that clearly moves two axes as ambiguous', () => {
    const { wizard, driver } = atThrottleStep();
    driver.hold({ throttle: 1, yaw: 0.6 }, 600);
    expect(wizard.view().status).toMatch(/只推一個方向/);
    expect(wizard.view().canAdvance).toBe(false);
  });

  it('accepts the thumb cross-talk measured on the Pocket (other axis up to 0.41)', () => {
    const { wizard, driver } = atThrottleStep();
    driver.hold({ throttle: 1, yaw: 0.41 }, 600);
    driver.hold({}, 100);
    expect(wizard.view().canAdvance).toBe(true);
    expect(wizard.view().assigned.throttle).toBeDefined();
  });

  it('requires the stick to come back before the step completes', () => {
    const wizard = new CalibrationWizard('test-radio');
    const driver = new Driver(wizard);
    for (const s of [{ throttle: 1 }, { yaw: 1 }, { pitch: 1 }, { roll: 1 }, { yaw: -1 }, { pitch: -1 }, { roll: -1 }, {}]) {
      driver.hold(s, 50);
    }
    wizard.next();
    driver.hold({}, 600);
    wizard.next();
    driver.hold({ throttle: 1 }, 600);
    expect(wizard.view().canAdvance).toBe(false);
    driver.hold({}, 10);
    expect(wizard.view().canAdvance).toBe(true);
  });

  it('binds an arm button only after ON then OFF', () => {
    const buttonRadio = (s: Sticks, t: number) => ({ ...scrambledRadio({ ...s, arm: false }, t), buttons: [false, s.arm] });
    const wizard = new CalibrationWizard('test-radio');
    const driver = new Driver(wizard, buttonRadio);
    driver.calibrate();
    expect(wizard.profile().arm).toEqual({ kind: 'button', index: 1, onPressed: true });
  });

  it('refuses to build a profile before confirm', () => {
    expect(() => new CalibrationWizard('x').profile()).toThrow(/尚未完成/);
  });
});
