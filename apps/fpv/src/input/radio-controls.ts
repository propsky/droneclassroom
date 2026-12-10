import type { Profile } from './profile';
import { armSwitch } from './to-control-frame';
import type { RawSample } from './types';

/** What the radio asked for this frame. */
export interface RadioCommands {
  pause: { toggle: true } | { set: boolean } | null; // button: toggle per press; switch: follow its position
  reset: boolean; // true once, when the reset control turns on
}

const NONE: RadioCommands = { pause: null, reset: false };

/**
 * Turns the optional pause / reset bindings into commands. Edges only: a control already on
 * when it is first seen never fires a reset, and a pause button toggles once per press.
 */
export class RadioControls {
  private pauseWas: boolean | null = null;
  private resetWas: boolean | null = null;
  private profile: Profile | null = null;

  /** `raw` null (no device, wizard open, not calibrated) forgets the previous state. */
  update(raw: RawSample | null, profile: Profile | null): RadioCommands {
    if (!raw || !profile || profile !== this.profile) {
      this.pauseWas = this.resetWas = null;
      this.profile = profile;
      if (!raw || !profile) return NONE;
    }
    let pause: RadioCommands['pause'] = null;
    if (profile.pause) {
      const on = armSwitch(raw, profile.pause);
      if (profile.pause.kind === 'axis') {
        if (on !== this.pauseWas) pause = { set: on }; // a switch says where it is, including at start
      } else if (on && this.pauseWas === false) pause = { toggle: true };
      this.pauseWas = on;
    }
    let reset = false;
    if (profile.reset) {
      const on = armSwitch(raw, profile.reset);
      reset = on && this.resetWas === false;
      this.resetWas = on;
    }
    return { pause, reset };
  }
}
