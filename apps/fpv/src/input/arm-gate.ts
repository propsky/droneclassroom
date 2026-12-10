import { t, type CoreKey } from '../i18n/i18n';
import type { ControlFrame } from './types';

export const ARM_MAX_THROTTLE = 0.05;

export interface GateInput {
  frame: ControlFrame | null; // calibrated frame; null when no usable sample
  connected: boolean;
  calibrated: boolean;
  pageActive: boolean; // visible and focused
}

export interface GateState {
  armed: boolean;
  /** Why the craft is disarmed or arming was refused; null when nothing to report. */
  message: string | null;
  /** True when flight must pause (disconnect, hidden page, not calibrated). */
  paused: boolean;
}

const MSG = {
  disconnected: 'gate.disconnected',
  inactive: 'gate.inactive',
  uncalibrated: 'gate.uncalibrated',
  switchOn: 'gate.switchOn',
  throttle: 'gate.throttle',
} as const satisfies Record<string, CoreKey>;

/**
 * Safety gate between the radio switch and the simulator. Arming needs an OFF→ON
 * transition with throttle below 5%; any interruption requires a fresh transition.
 */
export class ArmGate {
  private armed = false;
  private needsOff = true; // at start the switch must be seen OFF before arming
  private message: CoreKey | null = null; // translated when reported

  update(input: GateInput): GateState {
    const blocked = !input.connected
      ? MSG.disconnected
      : !input.pageActive
        ? MSG.inactive
        : !input.calibrated || !input.frame
          ? MSG.uncalibrated
          : null;
    if (blocked) {
      this.armed = false;
      this.needsOff = true;
      this.message = blocked;
      return this.state(true);
    }
    const frame = input.frame!;
    if (!frame.arm) {
      this.armed = false;
      this.needsOff = false;
      if (this.message === MSG.switchOn) this.message = null;
    } else if (!this.armed) {
      if (this.needsOff) {
        if (this.message === null || this.message === MSG.uncalibrated) this.message = MSG.switchOn;
      } else if (frame.throttle >= ARM_MAX_THROTTLE) {
        this.needsOff = true;
        this.message = MSG.throttle;
      } else {
        this.armed = true;
        this.message = null;
      }
    }
    return this.state(false);
  }

  /** Frame the simulator may use: disarmed means throttle is forced to zero. */
  static apply(frame: ControlFrame, state: GateState): ControlFrame {
    return state.armed ? { ...frame, arm: true } : { ...frame, arm: false, throttle: 0 };
  }

  private state(paused: boolean): GateState {
    return { armed: this.armed, message: this.message && t(this.message), paused };
  }
}
