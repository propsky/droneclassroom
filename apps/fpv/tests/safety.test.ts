import { describe, expect, it } from 'vitest';
import { ArmGate, type GateInput } from '../src/input/arm-gate';
import { DUMMY_PROFILE } from '../src/input/dummy-source';
import { ProfileStore, profileKey } from '../src/input/profile-store';
import type { ControlFrame } from '../src/input/types';

const frame = (arm: boolean, throttle = 0): ControlFrame => ({ t: 0, roll: 0, pitch: 0, yaw: 0, throttle, arm, mode: 'acro' });
const ok = (f: ControlFrame): GateInput => ({ frame: f, connected: true, calibrated: true, pageActive: true });

describe('ArmGate', () => {
  it('arms on an OFF→ON flip with throttle low', () => {
    const gate = new ArmGate();
    gate.update(ok(frame(false)));
    expect(gate.update(ok(frame(true))).armed).toBe(true);
  });

  it('refuses to arm when the switch is already ON at start', () => {
    const gate = new ArmGate();
    const state = gate.update(ok(frame(true)));
    expect(state.armed).toBe(false);
    expect(state.message).toMatch(/「關」/); // CREAFLY：繁中改成「開／關」
    gate.update(ok(frame(false)));
    expect(gate.update(ok(frame(true))).armed).toBe(true);
  });

  it('refuses to arm with throttle ≥ 5% and needs a fresh flip', () => {
    const gate = new ArmGate();
    gate.update(ok(frame(false, 0.2)));
    expect(gate.update(ok(frame(true, 0.2))).message).toMatch(/5%/);
    expect(gate.update(ok(frame(true, 0))).armed).toBe(false);
    gate.update(ok(frame(false, 0)));
    expect(gate.update(ok(frame(true, 0))).armed).toBe(true);
  });

  it.each([
    ['disconnect', { connected: false }, /斷線/],
    ['hidden or blurred page', { pageActive: false }, /分頁/],
    ['missing calibration', { calibrated: false }, /尚未校正/],
  ] as const)('disarms and pauses on %s, then needs throttle low and a re-flip', (_, change, reason) => {
    const gate = new ArmGate();
    gate.update(ok(frame(false)));
    gate.update(ok(frame(true, 0)));
    expect(gate.update(ok(frame(true, 0.5))).armed).toBe(true); // flying
    const state = gate.update({ ...ok(frame(true, 0.5)), ...change });
    expect(state).toMatchObject({ armed: false, paused: true });
    expect(state.message).toMatch(reason);
    expect(gate.update(ok(frame(true, 0))).armed).toBe(false);
    gate.update(ok(frame(false, 0)));
    expect(gate.update(ok(frame(true, 0))).armed).toBe(true);
  });

  it('zeroes throttle in the frame the simulator sees when disarmed', () => {
    const state = new ArmGate().update(ok(frame(true, 0.6)));
    expect(ArmGate.apply(frame(true, 0.6), state)).toMatchObject({ arm: false, throttle: 0 });
  });
});

class MemoryStore {
  data = new Map<string, string>();
  getItem = (k: string) => this.data.get(k) ?? null;
  setItem = (k: string, v: string) => void this.data.set(k, v);
  removeItem = (k: string) => void this.data.delete(k);
}

describe('ProfileStore', () => {
  it('round-trips a profile and remembers the device', () => {
    const mem = new MemoryStore();
    const store = new ProfileStore(mem);
    store.save(DUMMY_PROFILE);
    expect(new ProfileStore(mem).load('dummy')).toEqual({ status: 'ok', profile: DUMMY_PROFILE });
    expect(store.lastDevice()).toBe('dummy');
    expect(store.load('other')).toEqual({ status: 'none' });
  });

  it.each([
    ['corrupt JSON', '{not json'],
    ['wrong version', JSON.stringify({ ...DUMMY_PROFILE, version: 99 })],
    ['shared axis', JSON.stringify({ ...DUMMY_PROFILE, channels: { ...DUMMY_PROFILE.channels, yaw: DUMMY_PROFILE.channels.roll } })],
  ])('reports %s and keeps the original text', (_, text) => {
    const mem = new MemoryStore();
    mem.setItem(profileKey('dummy'), text);
    const result = new ProfileStore(mem).load('dummy');
    expect(result.status).toBe('invalid');
    if (result.status === 'invalid') expect(mem.getItem(result.backupKey)).toBe(text);
    expect(mem.getItem(profileKey('dummy'))).toBe(text);
  });

  it('refuses to save an invalid profile', () => {
    const bad = { ...DUMMY_PROFILE, deadzone: 3 };
    expect(() => new ProfileStore(new MemoryStore()).save(bad)).toThrow(/deadzone/);
  });
});
