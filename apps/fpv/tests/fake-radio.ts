import type { RawSample } from '../src/input/types';
import type { CalibrationWizard } from '../src/input/wizard';

export interface Sticks {
  throttle: number; // 0..1
  yaw: number; // -1..1
  pitch: number;
  roll: number;
  arm: boolean;
  pauseButton: boolean; // momentary button 0
  resetSwitch: boolean; // spare switch on axis 5
}

export const REST: Sticks = { throttle: 0, yaw: 0, pitch: 0, roll: 0, arm: false, pauseButton: false, resetSwitch: false };

/**
 * A made-up radio with a deliberately awkward layout: scrambled order, two inverted
 * axes, imperfect endpoints and centre, an arm switch on an axis, and an idle switch.
 */
export function scrambledRadio(sticks: Sticks, t: number): RawSample {
  const lo = -0.97;
  const hi = 0.99;
  const centred = (v: number) => (v >= 0 ? 0.01 + v * (hi - 0.01) : 0.01 + v * (0.01 - lo));
  return {
    t,
    deviceId: 'test-radio',
    axes: [
      centred(-sticks.pitch), // 0: pitch, inverted
      hi - sticks.throttle * (hi - lo), // 1: throttle, inverted
      centred(sticks.yaw), // 2: yaw
      centred(sticks.roll), // 3: roll
      sticks.arm ? 1 : -1, // 4: arm switch
      sticks.resetSwitch ? 1 : -1, // 5: spare switch (idle unless used as the reset control)
    ],
    buttons: [sticks.pauseButton, false],
  };
}

export type Radio = (sticks: Sticks, t: number) => RawSample;

export class Driver {
  now = 1000;

  constructor(
    private readonly wizard: CalibrationWizard,
    private readonly radio: Radio = scrambledRadio,
  ) {}

  hold(sticks: Partial<Sticks>, ms: number): void {
    const s = { ...REST, ...sticks };
    for (let end = this.now + ms; this.now < end; this.now += 4) {
      this.wizard.feed(this.radio(s, this.now), this.now);
    }
  }

  /** Runs every step with clean inputs and returns after reaching "confirm". */
  calibrate(): void {
    for (const s of [{ throttle: 1 }, { throttle: 0 }, { yaw: 1 }, { yaw: -1 }, { pitch: 1 }, { pitch: -1 }, { roll: 1 }, { roll: -1 }]) {
      this.hold(s, 100);
    }
    this.wizard.next();
    this.hold({}, 600);
    this.wizard.next();
    for (const s of [{ throttle: 1 }, { yaw: 1 }, { pitch: 1 }, { roll: 1 }]) {
      this.hold(s, 500);
      this.hold({}, 50);
      this.wizard.next();
    }
    this.hold({}, 50);
    this.hold({ arm: true }, 350);
    this.hold({ arm: false }, 350);
    this.wizard.next();
    this.wizard.next(); // pause control: optional, skipped
    this.wizard.next(); // reset control: optional, skipped
  }
}
