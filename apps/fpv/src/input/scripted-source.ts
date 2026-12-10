import type { DeviceInfo, InputSource, RawSample } from './types';

// DUMMY: replays a fixed stick script on the DUMMY_PROFILE axis layout. Reads no hardware.
// Used for layout/render checks (?input=dummy-flight); not a substitute for a real radio.
export interface ScriptStep {
  ms: number;
  throttle?: number; // 0..1
  yaw?: number;
  pitch?: number;
  roll?: number;
  arm?: boolean;
}

// Tuned for the default rates (Betaflight Actual, 670°/s at full stick): 537 ms of full back
// stick ≈ 360°, since the rate lag at the start and at the release cancel out.
// The idle start is long because the arm gate only sees the sticks once the page renders;
// if the gate first saw "arm ON + throttle up" it would (correctly) refuse to arm.
export const FLIGHT_SCRIPT: ScriptStep[] = [
  { ms: 2000 },
  { ms: 600, arm: true },
  { ms: 700, arm: true, throttle: 0.45 },
  { ms: 1500, arm: true, throttle: 0.33 },
  { ms: 200, arm: true, throttle: 0.6 },
  { ms: 537, arm: true, throttle: 0.12, pitch: -1 },
  { ms: 500, arm: true, throttle: 0.28 },
  { ms: 100000, arm: true, throttle: 0.329 },
];

const DEVICE: DeviceInfo = { id: 'dummy', name: 'Dummy flight script (no hardware)', axes: 4, buttons: 1 };

export class ScriptedInputSource implements InputSource {
  private start: number | null = null; // the script starts at the first poll

  constructor(private readonly now: () => number, private readonly script: ScriptStep[] = FLIGHT_SCRIPT) {}

  listDevices(): DeviceInfo[] {
    return [DEVICE];
  }

  select(): void {}

  poll(): RawSample {
    const t = this.now();
    this.start ??= t;
    let elapsed = t - this.start;
    const step = this.script.find((s) => (elapsed -= s.ms) < 0) ?? this.script[this.script.length - 1]!;
    const throttle = step.throttle ?? 0;
    return {
      t,
      deviceId: DEVICE.id,
      axes: [step.roll ?? 0, step.pitch ?? 0, throttle * 2 - 1, step.yaw ?? 0],
      buttons: [step.arm ?? false],
    };
  }
}
