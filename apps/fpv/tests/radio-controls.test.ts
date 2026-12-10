import { describe, expect, it } from 'vitest';
import { validateProfile, type Profile } from '../src/input/profile';
import { RadioControls } from '../src/input/radio-controls';
import { CalibrationWizard } from '../src/input/wizard';
import { Driver, REST, scrambledRadio, type Sticks } from './fake-radio';

/** Calibrates up to the pause step (sticks + arm on axis 4). */
function toPauseStep() {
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
  driver.hold({}, 50);
  driver.hold({ arm: true }, 350);
  driver.hold({}, 350);
  wizard.next();
  return { wizard, driver };
}

describe('binding radio controls in the wizard', () => {
  it('binds pause to a button and reset to a switch, and both end up in the profile', () => {
    const { wizard, driver } = toPauseStep();
    expect(wizard.step).toBe('pause');
    driver.hold({}, 50); // the step takes its baseline from the first reading
    driver.hold({ pauseButton: true }, 350);
    driver.hold({}, 350);
    expect(wizard.view().pause).toEqual({ kind: 'button', index: 0, onPressed: true });
    wizard.next();
    driver.hold({}, 50);
    driver.hold({ resetSwitch: true }, 350);
    driver.hold({}, 350);
    expect(wizard.view().reset).toMatchObject({ kind: 'axis', index: 5, onAbove: true });
    wizard.next();
    expect(wizard.profile()).toMatchObject({ pause: { kind: 'button', index: 0 }, reset: { kind: 'axis', index: 5 } });
  });

  it('never offers the arm switch again', () => {
    const { wizard, driver } = toPauseStep();
    driver.hold({}, 50);
    driver.hold({ arm: true }, 350);
    driver.hold({}, 350);
    expect(wizard.view().pause).toBeNull();
  });

  it('both steps can be skipped; the profile then has no pause / reset', () => {
    const { wizard } = toPauseStep();
    expect(wizard.view().canAdvance).toBe(true);
    wizard.next();
    wizard.next();
    const p = wizard.profile();
    expect(p.pause).toBeUndefined();
    expect(p.reset).toBeUndefined();
  });

  it('rejects a profile whose pause control is the arm switch; older profiles stay valid', () => {
    const { wizard } = toPauseStep();
    wizard.next();
    wizard.next();
    const p = wizard.profile();
    expect(validateProfile({ ...p, pause: p.arm })).toMatch(/same input as arm/);
    expect(validateProfile(p)).toEqual(p);
  });
});

describe('radio controls at run time', () => {
  const profile = (extra: Partial<Profile>): Profile => {
    const { wizard } = toPauseStep();
    wizard.next();
    wizard.next();
    return { ...wizard.profile(), ...extra };
  };
  const raw = (s: Partial<Sticks>) => scrambledRadio({ ...REST, ...s }, 0);

  it('a pause switch follows its position, including the first reading', () => {
    const p = profile({ pause: { kind: 'axis', index: 5, threshold: 0, onAbove: true } });
    const c = new RadioControls();
    expect(c.update(raw({ resetSwitch: true }), p).pause).toEqual({ set: true });
    expect(c.update(raw({ resetSwitch: true }), p).pause).toBeNull();
    expect(c.update(raw({}), p).pause).toEqual({ set: false });
  });

  it('a pause button toggles once per press', () => {
    const p = profile({ pause: { kind: 'button', index: 0, onPressed: true } });
    const c = new RadioControls();
    expect(c.update(raw({}), p).pause).toBeNull();
    expect(c.update(raw({ pauseButton: true }), p).pause).toEqual({ toggle: true });
    expect(c.update(raw({ pauseButton: true }), p).pause).toBeNull(); // held: no repeat
    expect(c.update(raw({}), p).pause).toBeNull();
  });

  it('reset fires once when the control turns on, never for a switch already on at start', () => {
    const p = profile({ reset: { kind: 'axis', index: 5, threshold: 0, onAbove: true } });
    const c = new RadioControls();
    expect(c.update(raw({ resetSwitch: true }), p).reset).toBe(false);
    expect(c.update(raw({}), p).reset).toBe(false);
    expect(c.update(raw({ resetSwitch: true }), p).reset).toBe(true);
    expect(c.update(raw({ resetSwitch: true }), p).reset).toBe(false);
    expect(c.update(null, p)).toEqual({ pause: null, reset: false, mode: null }); // e.g. wizard open
    expect(c.update(raw({ resetSwitch: true }), p).reset).toBe(false); // state was forgotten
  });
});
