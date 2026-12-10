import { PROFILE_VERSION, type Profile } from './profile';
import type { DeviceInfo, InputSource, RawSample } from './types';

// DUMMY: scripted data standing in for a real radio. Reads no hardware.
const DUMMY_MAP = { roll: 0, pitch: 1, throttle: 2, yaw: 3 } as const;
const unit = { min: -1, center: 0, max: 1 };
export const DUMMY_PROFILE: Profile = {
  version: PROFILE_VERSION,
  deviceId: 'dummy',
  axisRanges: [unit, unit, { ...unit, center: -1 }, unit],
  channels: {
    roll: { index: DUMMY_MAP.roll, ...unit, inverted: false },
    pitch: { index: DUMMY_MAP.pitch, ...unit, inverted: false },
    throttle: { index: DUMMY_MAP.throttle, ...unit, inverted: false },
    yaw: { index: DUMMY_MAP.yaw, ...unit, inverted: false },
  },
  arm: { kind: 'button', index: 0, onPressed: true },
  deadzone: 0,
};
export const SEGMENT_MS = 2000;
export const DUMMY_SEQUENCE = ['throttle', 'yaw', 'pitch', 'roll'] as const;

const DEVICE: DeviceInfo = { id: 'dummy', name: 'Dummy radio (no hardware)', axes: 4, buttons: 1 };

export class DummyInputSource implements InputSource {
  private readonly start: number;

  constructor(private readonly now: () => number) {
    this.start = now();
  }

  listDevices(): DeviceInfo[] {
    return [DEVICE];
  }

  select(): void {} // only one fake device

  // Moves one channel at a time so each stick direction can be checked by eye.
  poll(): RawSample {
    const t = this.now();
    const elapsed = t - this.start;
    const segment = Math.floor(elapsed / SEGMENT_MS) % DUMMY_SEQUENCE.length;
    const active = DUMMY_SEQUENCE[segment];
    const phase = (elapsed % SEGMENT_MS) / SEGMENT_MS;
    const sweep = Math.sin(2 * Math.PI * phase);

    const axes = [0, 0, -1, 0];
    if (active === 'throttle') axes[DUMMY_MAP.throttle] = -1 + 2 * Math.sin(Math.PI * phase);
    else if (active) axes[DUMMY_MAP[active]] = sweep;

    return { t, deviceId: DEVICE.id, axes, buttons: [active !== 'throttle'] };
  }
}
