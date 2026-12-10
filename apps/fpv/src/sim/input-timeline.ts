import type { ControlFrame } from '../input/types';

export const NEUTRAL: ControlFrame = { t: 0, roll: 0, pitch: 0, yaw: 0, throttle: 0, arm: false, mode: 'acro' };

/**
 * Time-ordered input frames in simulation time. The input in effect at time t is the
 * last frame with frame.t ≤ t, so results do not depend on how often frames are rendered.
 */
export class InputTimeline {
  private frames: ControlFrame[] = [];
  private cursor = 0;

  constructor(frames: readonly ControlFrame[] = []) {
    for (const f of frames) this.push(f);
  }

  push(frame: ControlFrame): void {
    const last = this.frames[this.frames.length - 1];
    if (last && frame.t < last.t) throw new Error(`Input frame out of order: ${frame.t} < ${last.t}`);
    this.frames.push(frame);
  }

  /** Lookups must move forward in time (true for the simulation loop). */
  at(t: number): ControlFrame {
    if (this.cursor > 0 && this.frames[this.cursor]!.t > t) this.cursor = 0;
    while (this.cursor + 1 < this.frames.length && this.frames[this.cursor + 1]!.t <= t) this.cursor++;
    const frame = this.frames[this.cursor];
    return frame && frame.t <= t ? frame : NEUTRAL;
  }

  all(): readonly ControlFrame[] {
    return this.frames;
  }

  /** Drops frames older than `t`, keeping the one still in effect. */
  trimBefore(t: number): void {
    let keep = 0;
    while (keep + 1 < this.frames.length && this.frames[keep + 1]!.t <= t) keep++;
    if (keep > 0) {
      this.frames = this.frames.slice(keep);
      this.cursor = 0;
    }
  }
}
