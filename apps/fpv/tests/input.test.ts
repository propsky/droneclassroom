import { describe, expect, it } from 'vitest';
import { DUMMY_PROFILE, DummyInputSource, SEGMENT_MS } from '../src/input/dummy-source';
import { GamepadInputSource, type GamepadLike } from '../src/input/gamepad-source';
import { withChannel } from '../src/input/profile';
import { RateMeter } from '../src/input/rate-meter';
import { centredAxis, toControlFrame } from '../src/input/to-control-frame';
import { percent, stickPoints } from '../src/ui/stick-model';

function frameAt(ms: number) {
  let now = 500;
  const source = new DummyInputSource(() => now);
  now += ms;
  return toControlFrame(source.poll(), DUMMY_PROFILE);
}

describe('dummy input', () => {
  it('starts at rest: throttle low, sticks centred, disarmed', () => {
    expect(frameAt(0)).toMatchObject({ throttle: 0, roll: 0, pitch: 0, yaw: 0, arm: false });
  });

  it.each([
    ['throttle', SEGMENT_MS * 0.5],
    ['yaw', SEGMENT_MS * 1.25],
    ['pitch', SEGMENT_MS * 2.25],
    ['roll', SEGMENT_MS * 3.25],
  ] as const)('moves only %s in its segment', (channel, ms) => {
    const frame = frameAt(ms);
    for (const name of ['throttle', 'yaw', 'pitch', 'roll'] as const) {
      expect(frame[name]).toBeCloseTo(name === channel ? 1 : 0);
    }
  });
});

describe('toControlFrame', () => {
  const raw = { t: 1, deviceId: 'x', axes: [2, -2, 0, 0], buttons: [true] };

  it('clamps out-of-range axes', () => {
    expect(toControlFrame(raw, DUMMY_PROFILE)).toMatchObject({ roll: 1, pitch: -1, throttle: 0.5, arm: true });
  });

  it('rejects a missing axis or button instead of guessing', () => {
    expect(() => toControlFrame({ ...raw, axes: [0] }, DUMMY_PROFILE)).toThrow(/axis 1/);
    expect(() => toControlFrame({ ...raw, axes: [NaN, 0, 0, 0] }, DUMMY_PROFILE)).toThrow(/axis 0/);
    expect(() => toControlFrame({ ...raw, buttons: [] }, DUMMY_PROFILE)).toThrow(/button 0/);
  });

  it('applies deadzone and rescales so the end is still ±1', () => {
    const cal = { index: 0, min: -1, center: 0, max: 1, inverted: false };
    expect(centredAxis(0.05, cal, 0.1)).toBe(0);
    expect(centredAxis(1, cal, 0.1)).toBe(1);
    expect(centredAxis(0.55, cal, 0.1)).toBeCloseTo(0.5);
    expect(centredAxis(-0.55, { ...cal, inverted: true }, 0.1)).toBeCloseTo(0.5);
  });
});

describe('editing the profile', () => {
  it('swaps an axis using its recorded range, and can invert', () => {
    const edited = withChannel(DUMMY_PROFILE, 'roll', { index: 3 });
    expect(edited).toMatch(/share one axis/);
    const flipped = withChannel(DUMMY_PROFILE, 'roll', { inverted: true });
    if (typeof flipped === 'string') throw new Error(flipped);
    expect(toControlFrame({ t: 0, deviceId: 'dummy', axes: [1, 0, -1, 0], buttons: [false] }, flipped).roll).toBe(-1);
  });

  it('refuses an axis that has no recorded range', () => {
    expect(withChannel(DUMMY_PROFILE, 'roll', { index: 9 })).toMatch(/no recorded range/);
  });
});

describe('GamepadInputSource', () => {
  const pad = (over: Partial<GamepadLike> = {}): GamepadLike => ({
    id: 'Pocket (Vendor: 1209 Product: 4f54)', index: 0, connected: true, timestamp: 10,
    axes: [0.1, -0.2], buttons: [{ pressed: true }], ...over,
  });

  it('lists devices with their axis and button counts', () => {
    const source = new GamepadInputSource(() => [null, pad()]);
    expect(source.listDevices()).toEqual([{ id: pad().id, name: pad().id, axes: 2, buttons: 1 }]);
  });

  it('returns samples only for the selected, present device', () => {
    let pads: (GamepadLike | null)[] = [pad()];
    const source = new GamepadInputSource(() => pads);
    expect(source.poll()).toBeNull();
    source.select(pad().id);
    expect(source.poll()).toEqual({ t: 10, deviceId: pad().id, axes: [0.1, -0.2], buttons: [true] });
    pads = [pad({ connected: false })];
    expect(source.poll()).toBeNull();
  });
});

describe('RateMeter', () => {
  it('counts only new samples and ignores idle gaps', () => {
    const meter = new RateMeter();
    let now = 0;
    for (let i = 0; i < 20; i++) {
      meter.observe(i, now); // new sample every 8 ms
      meter.observe(i, now + 4); // repeated poll, same device timestamp
      now += 8;
    }
    now += 1000; // sticks idle: the 1 s gap is excluded
    for (let i = 100; i < 110; i++, now += 8) meter.observe(i, now);
    const reading = meter.reading(now);
    expect(reading?.meanIntervalMs).toBeCloseTo(8);
    expect(reading?.slow).toBe(false);
  });

  it('warns when the mean interval exceeds 15 ms and needs enough data', () => {
    const meter = new RateMeter();
    expect(meter.reading(0)).toBeNull();
    for (let i = 0; i < 10; i++) meter.observe(i, i * 20);
    expect(meter.reading(200)?.slow).toBe(true);
  });
});

describe('Mode 2 stick positions', () => {
  it('puts throttle/yaw on the left and pitch/roll on the right', () => {
    const base = { t: 0, arm: false, mode: 'acro' as const };
    const points = stickPoints({ ...base, throttle: 1, yaw: -1, pitch: 1, roll: 1 });
    expect(points.left).toEqual({ left: 0, top: 0 });
    expect(points.right).toEqual({ left: 100, top: 0 });
    expect(percent(-0.5)).toBe('-50%');
  });
});
