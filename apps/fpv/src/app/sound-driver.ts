import { soundEvents, soundState, motorTone, type SoundState } from '../audio/sound-events';
import { maxThrustN, DEFAULT_DRONE } from '../config/drone';
import type { KeyValueStore } from '../input/profile-store';
import { length } from '../math/vec3';
import { createSoundControls } from '../ui/sound-controls';
import type { Frame } from './display';

/**
 * Sounds follow the displayed sample, so live flight and replay sound the same.
 * `armed` is the arm state the simulation used for that sample (gated input, or the demo's).
 * `moving`: time is advancing (live and not paused, or replay playing); otherwise only silence.
 */
export function createSoundDriver(storage: KeyValueStore | null, report: (msg: string) => void): (f: Frame, armed: boolean, moving: boolean) => void {
  const synth = createSoundControls(storage, report);
  let prev: SoundState | null = null;
  return (f, armed, moving) => {
    const cur = soundState(f.sample, armed, f.rotation0);
    if (moving) for (const e of soundEvents(prev, cur)) synth.play(e);
    prev = cur;
    const s = f.sample;
    synth.setMotor(moving && !s.state.crashed ? motorTone(s.thrust, maxThrustN(DEFAULT_DRONE), armed, length(s.state.vel)) : null);
  };
}
