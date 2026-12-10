import { describe, expect, it } from 'vitest';
import { InputController } from '../src/input/input-controller';
import { GamepadInputSource, type GamepadLike } from '../src/input/gamepad-source';
import { ProfileStore, profileKey } from '../src/input/profile-store';
import { REST, scrambledRadio, type Sticks } from './fake-radio';

class MemoryStore {
  data = new Map<string, string>();
  getItem = (k: string) => this.data.get(k) ?? null;
  setItem = (k: string, v: string) => void this.data.set(k, v);
  removeItem = (k: string) => void this.data.delete(k);
}

/** A browser-like pad list driven by fake-radio stick positions. */
class Bench {
  sticks: Sticks = { ...REST };
  plugged = true;
  now = 0;
  id = 'test-radio';
  readonly store = new MemoryStore();

  pads = (): GamepadLike[] => {
    if (!this.plugged) return [];
    const raw = scrambledRadio(this.sticks, this.now);
    return [{ id: this.id, index: 0, connected: true, timestamp: this.now, axes: raw.axes, buttons: raw.buttons.map((pressed) => ({ pressed })) }];
  };

  controller(): InputController {
    return new InputController(new GamepadInputSource(this.pads), new ProfileStore(this.store));
  }

  run(c: InputController, sticks: Partial<Sticks>, ms: number, pageActive = true) {
    this.sticks = { ...REST, ...sticks };
    let snap = c.tick(this.now, pageActive);
    for (const end = this.now + ms; this.now < end; ) {
      this.now += 4;
      snap = c.tick(this.now, pageActive);
    }
    return snap;
  }

  /** `armSwitch` false: the arm step is skipped, as on a radio whose switch reaches no channel. */
  calibrate(c: InputController, armSwitch = true): void {
    for (const s of [{ throttle: 1 }, { yaw: 1 }, { yaw: -1 }, { pitch: 1 }, { pitch: -1 }, { roll: 1 }, { roll: -1 }, {}]) this.run(c, s, 60);
    c.wizardNext();
    this.run(c, {}, 600);
    c.wizardNext();
    for (const s of [{ throttle: 1 }, { yaw: 1 }, { pitch: 1 }, { roll: 1 }]) {
      this.run(c, s, 500);
      this.run(c, {}, 40);
      c.wizardNext();
    }
    this.run(c, {}, 40);
    if (armSwitch) {
      this.run(c, { arm: true }, 350);
      this.run(c, {}, 350);
    }
    c.wizardNext();
    c.wizardNext(); // pause control skipped
    c.wizardNext(); // reset control skipped
    c.saveCalibration();
  }
}

describe('InputController', () => {
  it('auto-selects a single device and asks for calibration', () => {
    const bench = new Bench();
    const snap = bench.run(bench.controller(), {}, 10);
    expect(snap).toMatchObject({ connection: 'Connected', selected: 'test-radio', frame: null });
  });

  it('calibrates, becomes Ready, and re-applies the profile after a reload', () => {
    const bench = new Bench();
    const first = bench.controller();
    bench.run(first, {}, 10);
    first.startCalibration();
    expect(bench.run(first, {}, 10).connection).toBe('Calibrating');
    bench.calibrate(first);
    expect(bench.run(first, { pitch: 1 }, 10)).toMatchObject({ connection: 'Ready', frame: { pitch: 1 } });

    const reloaded = bench.controller();
    expect(bench.run(reloaded, { roll: -1 }, 10)).toMatchObject({ connection: 'Ready', frame: { roll: -1 } });
  });

  it('arms, then disarms and pauses when the cable is pulled', () => {
    const bench = new Bench();
    const c = bench.controller();
    bench.run(c, {}, 10);
    c.startCalibration();
    bench.calibrate(c);
    bench.run(c, {}, 20);
    expect(bench.run(c, { arm: true }, 20).gate.armed).toBe(true);
    expect(bench.run(c, { arm: true, throttle: 0.5 }, 20).flight?.throttle).toBeCloseTo(0.5);
    bench.plugged = false;
    const snap = bench.run(c, { arm: true }, 20);
    expect(snap).toMatchObject({ connection: 'Disconnected', flight: null, gate: { armed: false, paused: true } });
    bench.plugged = true;
    expect(bench.run(c, { arm: true }, 20).gate.armed).toBe(false); // needs a fresh flip
  });

  it('without an arm switch, Space arms the radio under the same gate rules', () => {
    const bench = new Bench();
    const c = bench.controller();
    bench.run(c, {}, 10);
    c.startCalibration();
    expect(c.armsWithKeyboard).toBe(false); // not while calibrating
    bench.calibrate(c, false);
    const ready = bench.run(c, { arm: true }, 20); // the unbound switch does nothing
    expect(ready).toMatchObject({ connection: 'Ready', gate: { armed: false } });
    expect(ready.profile?.arm).toBeUndefined();
    expect(c.armsWithKeyboard).toBe(true);

    c.toggleKeyArm();
    expect(bench.run(c, { throttle: 0.5 }, 20).gate.armed).toBe(false); // throttle must be low to arm
    c.toggleKeyArm();
    bench.run(c, {}, 20);
    c.toggleKeyArm();
    expect(bench.run(c, {}, 20).gate.armed).toBe(true);
    expect(bench.run(c, { throttle: 0.5 }, 20).flight?.throttle).toBeCloseTo(0.5);

    bench.run(c, {}, 20, false); // blur disarms and clears the key arm
    expect(bench.run(c, {}, 20).gate.armed).toBe(false);
    c.toggleKeyArm();
    expect(bench.run(c, {}, 20).gate.armed).toBe(true);
  });

  it('reports a corrupt profile as an error and keeps the original', () => {
    const bench = new Bench();
    bench.store.setItem(profileKey('test-radio'), '{broken');
    const snap = bench.run(bench.controller(), {}, 10);
    expect(snap.connection).toBe('Error');
    expect(snap.error).toMatch(/重新校正/);
    expect(bench.store.getItem(`${profileKey('test-radio')}.invalid`)).toBe('{broken');
  });

  it('lets the user flip a channel and persists the edit', () => {
    const bench = new Bench();
    const c = bench.controller();
    bench.run(c, {}, 10);
    c.startCalibration();
    bench.calibrate(c);
    c.editChannel('roll', { inverted: true });
    expect(bench.run(bench.controller(), { roll: 1 }, 10).frame?.roll).toBe(-1);
    expect(() => c.editChannel('roll', { index: 0 })).toThrow(/share one axis/);
  });

  it('hands every 4 ms poll to the simulation, gated by the arm switch', () => {
    const bench = new Bench();
    const c = bench.controller();
    bench.run(c, {}, 10);
    c.startCalibration();
    bench.calibrate(c);
    bench.run(c, {}, 20);
    expect(bench.run(c, { arm: true }, 20).gate.armed).toBe(true);
    c.takeFlightFrames();
    bench.sticks = { ...REST, arm: true, throttle: 0.5, pitch: -1 };
    for (let i = 0; i < 5; i++) c.poll((bench.now += 4)); // five polls between two display frames
    const frames = c.takeFlightFrames();
    expect(frames).toHaveLength(5);
    expect(frames.map((f) => f.now)).toEqual([4, 8, 12, 16, 20].map((d) => bench.now - 20 + d));
    expect(frames[0]!.frame).toMatchObject({ arm: true, pitch: -1 });
    expect(frames[0]!.frame.throttle).toBeCloseTo(0.5, 1);
    expect(c.takeFlightFrames()).toEqual([]); // drained
    bench.sticks = { ...REST, arm: false, throttle: 0.5 };
    c.poll((bench.now += 4));
    expect(c.takeFlightFrames()[0]!.frame).toMatchObject({ arm: false, throttle: 0 }); // switch OFF = no thrust at once
  });
});

describe('reusing a same-model calibration', () => {
  const RADIO_A = 'Radiomaster TX16S Joystick (Vendor: 1209 Product: 4f54)';
  const RADIO_B = 'RadioMaster Pocket Joystick (Vendor: 1209 Product: 4f54)';

  it('a new radio of the same USB model is offered the other one’s calibration, checked at the confirm step, then saved for it', () => {
    const bench = new Bench();
    bench.id = RADIO_A;
    const a = bench.controller();
    bench.run(a, {}, 10);
    a.startCalibration();
    bench.calibrate(a);
    expect(bench.run(a, {}, 10).connection).toBe('Ready');

    bench.id = RADIO_B; // the new radio, plugged into the same browser
    const b = bench.controller();
    const fresh = bench.run(b, {}, 10);
    expect(fresh).toMatchObject({ connection: 'Connected', frame: null, borrowFrom: RADIO_A });
    expect(fresh.flight).toBeNull(); // nothing flies before the pilot confirms

    b.borrowCalibration();
    const review = bench.run(b, { pitch: 1 }, 20);
    expect(review.wizard?.step).toBe('confirm');
    expect(review.frame?.pitch).toBeCloseTo(1, 1); // live preview with the borrowed mapping
    expect(review.flight).toBeNull();
    b.saveCalibration();
    expect(bench.run(b, { pitch: 1 }, 10)).toMatchObject({ connection: 'Ready', borrowFrom: null, frame: { pitch: 1 } });
    expect(bench.store.getItem(profileKey(RADIO_B))).toContain(RADIO_B);

    const reloaded = bench.controller();
    expect(bench.run(reloaded, {}, 10).connection).toBe('Ready'); // its own calibration from now on
  });

  it('cancelling the check leaves the new radio uncalibrated, still offered the calibration', () => {
    const bench = new Bench();
    bench.id = RADIO_A;
    const a = bench.controller();
    bench.run(a, {}, 10);
    a.startCalibration();
    bench.calibrate(a);
    bench.id = RADIO_B;
    const b = bench.controller();
    bench.run(b, {}, 10);
    b.borrowCalibration();
    bench.run(b, {}, 10);
    b.cancelCalibration();
    expect(bench.run(b, {}, 10)).toMatchObject({ connection: 'Connected', borrowFrom: RADIO_A });
    expect(bench.store.getItem(profileKey(RADIO_B))).toBeNull();
  });

  it('a radio of another model is not offered it', () => {
    const bench = new Bench();
    bench.id = RADIO_A;
    const a = bench.controller();
    bench.run(a, {}, 10);
    a.startCalibration();
    bench.calibrate(a);
    bench.id = 'Xbox Controller (STANDARD GAMEPAD Vendor: 045e Product: 02ea)';
    expect(bench.run(bench.controller(), {}, 10).borrowFrom).toBeNull();
  });
});

