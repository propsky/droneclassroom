import type { Profile } from './profile';
import { armSwitch, switchMode } from './to-control-frame';
import type { FlightMode } from '../fc/level';
import type { RawSample } from './types';

/** What the radio asked for this frame. */
export interface RadioCommands {
  pause: { toggle: true } | { set: boolean } | null; // button: toggle per press; switch: follow its position
  reset: boolean; // true once, when the reset control turns on
  mode: FlightMode | null; // CREAFLY：模式開關換段時（含第一次看到）要切的模式
}

const NONE: RadioCommands = { pause: null, reset: false, mode: null };

/**
 * Turns the optional pause / reset bindings into commands. Edges only: a control already on
 * when it is first seen never fires a reset, and a pause button toggles once per press.
 */
export class RadioControls {
  private pauseWas: boolean | null = null;
  private resetWas: boolean | null = null;
  private modeWas: FlightMode | null = null;
  private profile: Profile | null = null;

  /** `raw` null (no device, wizard open, not calibrated) forgets the previous state. */
  update(raw: RawSample | null, profile: Profile | null): RadioCommands {
    if (!raw || !profile || profile !== this.profile) {
      this.pauseWas = this.resetWas = null;
      this.modeWas = null;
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
    let mode: FlightMode | null = null;
    if (profile.modeSwitch) {
      const m = switchMode(raw, profile.modeSwitch, profile);
      if (m !== this.modeWas) mode = m; // 開關說自己在哪一段，一開始也算
      this.modeWas = m;
    } else this.modeWas = null;
    return { pause, reset, mode };
  }
}
