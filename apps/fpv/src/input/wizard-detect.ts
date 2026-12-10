import type { ArmBinding } from './profile';
import type { RawSample } from './types';

// Thresholds from the spec (not yet verified on a Pocket; tune after Phase 1 hardware tests).
export const STILL_MS = 500;
export const STILL_SPREAD = 0.04;
export const PUSH_FRACTION = 0.7;
export const PUSH_HOLD_MS = 400;
// Was 0.3 (spec); the Pocket test (2026-12-01) showed thumb cross-talk up to 0.41 on full pushes.
export const OTHER_AXIS_FRACTION = 0.5;
export const RETURN_FRACTION = 0.2;
export const ARM_JUMP = 0.5;
export const ARM_HOLD_MS = 300;

/** True once every axis stayed within a STILL_SPREAD band for STILL_MS. */
export class StillnessDetector {
  private since = 0;
  private lo: number[] = [];
  private hi: number[] = [];

  feed(axes: number[], now: number): boolean {
    const lo = axes.map((v, i) => Math.min(v, this.lo[i] ?? v));
    const hi = axes.map((v, i) => Math.max(v, this.hi[i] ?? v));
    if (this.lo.length !== axes.length || lo.some((v, i) => hi[i]! - v > STILL_SPREAD)) {
      this.since = now;
      this.lo = [...axes];
      this.hi = [...axes];
      return false;
    }
    this.lo = lo;
    this.hi = hi;
    return now - this.since >= STILL_MS;
  }
}

/** Signed deflection of an axis from rest, as a fraction of its travel on that side. */
export function deflection(value: number, rest: number, min: number, max: number): number {
  const dev = value - rest;
  const span = dev >= 0 ? max - rest : rest - min;
  return span > 1e-6 ? dev / span : 0;
}

interface ArmCandidate {
  kind: 'button' | 'axis';
  index: number;
  base: number;
  on: number;
}

/** Detects a switch flipped ON then back OFF (or a button pressed and released); returns the binding. */
export class ArmDetector {
  private base: RawSample | null = null;
  private held: { c: ArmCandidate; since: number } | null = null;
  private on: ArmCandidate | null = null;
  private offSince: number | null = null;

  /** `stickAxes` / `usedButtons`: inputs already taken (sticks, arm, pause) that must not be picked again. */
  constructor(private readonly stickAxes: readonly number[], private readonly usedButtons: readonly number[] = []) {}

  get sawOn(): boolean {
    return this.on !== null;
  }

  feed(sample: RawSample, now: number): ArmBinding | null {
    if (!this.base) {
      this.base = sample;
      return null;
    }
    if (!this.on) {
      const c = this.candidate(sample);
      if (!c) this.held = null;
      else if (!this.held || this.held.c.kind !== c.kind || this.held.c.index !== c.index) {
        this.held = { c, since: now };
      } else if (now - this.held.since >= ARM_HOLD_MS) this.on = c;
      return null;
    }
    const value = this.valueOf(sample, this.on);
    const back = this.on.kind === 'button' ? value === this.on.base : Math.abs(value - this.on.base) < ARM_JUMP / 2;
    if (!back) this.offSince = null;
    else if (this.offSince === null) this.offSince = now;
    else if (now - this.offSince >= ARM_HOLD_MS) return this.binding(this.on);
    return null;
  }

  private valueOf(sample: RawSample, c: { kind: string; index: number }): number {
    return c.kind === 'button' ? Number(sample.buttons[c.index] ?? false) : (sample.axes[c.index] ?? 0);
  }

  private candidate(sample: RawSample): ArmCandidate | null {
    const base = this.base!;
    const b = sample.buttons.findIndex((p, i) => !this.usedButtons.includes(i) && p !== (base.buttons[i] ?? false));
    if (b >= 0) return { kind: 'button', index: b, base: Number(base.buttons[b] ?? false), on: Number(sample.buttons[b]) };
    const a = sample.axes.findIndex(
      (v, i) => !this.stickAxes.includes(i) && Math.abs(v - (base.axes[i] ?? v)) > ARM_JUMP,
    );
    if (a >= 0) return { kind: 'axis', index: a, base: base.axes[a]!, on: sample.axes[a]! };
    return null;
  }

  private binding(c: ArmCandidate): ArmBinding {
    if (c.kind === 'button') return { kind: 'button', index: c.index, onPressed: c.on === 1 };
    return { kind: 'axis', index: c.index, threshold: (c.base + c.on) / 2, onAbove: c.on > c.base };
  }
}

export type PushStatus =
  | { kind: 'idle' }
  | { kind: 'holding'; index: number }
  | { kind: 'ambiguous'; others: number[] }
  | { kind: 'taken'; index: number; owner: string }
  | { kind: 'release'; index: number; inverted: boolean }
  | { kind: 'done'; index: number; inverted: boolean };

/**
 * Finds the one axis pushed ≥70% from rest for 400 ms while no other axis is ≥50%,
 * then waits for it to return below 20%. Expected direction is positive (up / right);
 * a negative deflection means the axis is inverted.
 */
export class PushDetector {
  private hold: { index: number; sign: number; since: number } | null = null;
  private found: { index: number; inverted: boolean } | null = null;

  constructor(
    private readonly rest: readonly number[],
    private readonly owners: ReadonlyMap<number, string>,
  ) {}

  feed(axes: number[], min: readonly number[], max: readonly number[], now: number): PushStatus {
    const fr = axes.map((v, i) => deflection(v, this.rest[i] ?? v, min[i] ?? v, max[i] ?? v));
    if (this.found) {
      const { index, inverted } = this.found;
      const back = Math.abs(fr[index] ?? 0) < RETURN_FRACTION;
      return { kind: back ? 'done' : 'release', index, inverted };
    }
    let top = -1;
    fr.forEach((f, i) => {
      if (top < 0 || Math.abs(f) > Math.abs(fr[top]!)) top = i;
    });
    if (top < 0 || Math.abs(fr[top]!) < PUSH_FRACTION) {
      this.hold = null;
      return { kind: 'idle' };
    }
    const others = fr.flatMap((f, i) => (i !== top && Math.abs(f) >= OTHER_AXIS_FRACTION ? [i] : []));
    if (others.length) {
      this.hold = null;
      return { kind: 'ambiguous', others: [top, ...others] };
    }
    const owner = this.owners.get(top);
    if (owner) {
      this.hold = null;
      return { kind: 'taken', index: top, owner };
    }
    const sign = Math.sign(fr[top]!);
    if (!this.hold || this.hold.index !== top || this.hold.sign !== sign) {
      this.hold = { index: top, sign, since: now };
    } else if (now - this.hold.since >= PUSH_HOLD_MS) {
      this.found = { index: top, inverted: sign < 0 };
      return { kind: 'release', ...this.found };
    }
    return { kind: 'holding', index: top };
  }
}
