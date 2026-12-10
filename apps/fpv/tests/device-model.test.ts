import { describe, expect, it } from 'vitest';
import { displayName, modelOf } from '../src/input/device-model';
import { ProfileStore } from '../src/input/profile-store';

describe('USB model of a gamepad id', () => {
  it('reads Chrome and Firefox ids; none from a bare name', () => {
    expect(modelOf('Radiomaster TX16S Joystick (Vendor: 1209 Product: 4f54)')).toBe('1209:4f54');
    expect(modelOf('Xbox Controller (STANDARD GAMEPAD Vendor: 045e Product: 02EA)')).toBe('045e:02ea');
    expect(modelOf('1209-4f54-EdgeTX Radiomaster Pocket Joystick')).toBe('1209:4f54');
    expect(modelOf('45e-2ea-Microsoft X-Box One pad')).toBe('045e:02ea');
    expect(modelOf('EdgeTX Joystick')).toBeNull();
  });

  it('shows the name without the USB codes', () => {
    expect(displayName('Radiomaster TX16S Joystick (Vendor: 1209 Product: 4f54)')).toBe('Radiomaster TX16S Joystick');
    expect(displayName('Xbox Controller (STANDARD GAMEPAD Vendor: 045e Product: 02ea)')).toBe('Xbox Controller');
    expect(displayName('1209-4f54-EdgeTX Radiomaster Pocket Joystick')).toBe('EdgeTX Radiomaster Pocket Joystick');
    expect(displayName('EdgeTX Joystick')).toBe('EdgeTX Joystick');
  });
});

describe('same-model calibration lookup', () => {
  const memory = () => {
    const data = new Map<string, string>();
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
  };
  const profile = (deviceId: string) => ({
    version: 1 as const, deviceId, deadzone: 0.02,
    axisRanges: [0, 1, 2, 3].map(() => ({ min: -1, center: 0, max: 1 })),
    channels: { throttle: { index: 2, min: -1, center: 0, max: 1, inverted: false }, yaw: { index: 3, min: -1, center: 0, max: 1, inverted: false }, pitch: { index: 1, min: -1, center: 0, max: 1, inverted: false }, roll: { index: 0, min: -1, center: 0, max: 1, inverted: false } },
  });

  it('finds the most recent other device of the same model, never itself or another model', () => {
    const store = new ProfileStore(memory());
    store.save(profile('1209-4f54-Old radio'));
    store.save(profile('Pad (Vendor: 045e Product: 02ea)'));
    store.save(profile('1209-4f54-Newer radio'));
    expect(store.sameModel('1209-4f54-Third radio')?.deviceId).toBe('1209-4f54-Newer radio');
    expect(store.sameModel('1209-4f54-Newer radio')?.deviceId).toBe('1209-4f54-Old radio');
    expect(store.sameModel('Other (Vendor: 1234 Product: 0001)')).toBeNull();
    expect(store.sameModel('Bare name')).toBeNull();
  });

  it('a removed calibration is no longer offered', () => {
    const store = new ProfileStore(memory());
    store.save(profile('1209-4f54-Old radio'));
    store.remove('1209-4f54-Old radio');
    expect(store.sameModel('1209-4f54-New radio')).toBeNull();
  });
});
