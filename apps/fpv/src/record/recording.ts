import { t } from '../i18n/i18n';
import type { FlightSample } from '../sim/sample';

/** Samples kept per recording: every 8 ms (125 Hz) is plenty for display; integrals are exact per sample. */
export const RECORD_EVERY_MS = 8;
/** Longest recording; the session cuts a longer flight into several attempts before this is hit. */
export const MAX_RECORD_MS = 180_000;

export interface Recording {
  samples: FlightSample[]; // time-ordered, sim time
  truncated: boolean; // hit MAX_RECORD_MS; later samples were dropped
}

export const startT = (r: Recording): number => r.samples[0]?.t ?? 0;
export const endT = (r: Recording): number => r.samples[r.samples.length - 1]?.t ?? 0;
export const durationMs = (r: Recording): number => endT(r) - startT(r);

/** Appends simulation samples at a fixed spacing; the newest sample is always kept as the tail. */
export class Recorder {
  private readonly samples: FlightSample[] = [];
  private truncated = false;
  private pendingTail: FlightSample | null = null;

  push(s: FlightSample): void {
    const last = this.samples[this.samples.length - 1];
    if (last && s.t - this.samples[0]!.t > MAX_RECORD_MS) {
      this.truncated = true;
      return;
    }
    if (!last || s.t - last.t >= RECORD_EVERY_MS) {
      this.samples.push(s);
      this.pendingTail = null;
    } else this.pendingTail = s;
  }

  /** True when a sample at time t no longer fits (it would be dropped). */
  overflows(t: number): boolean {
    const first = this.samples[0];
    return first !== undefined && t - first.t > MAX_RECORD_MS;
  }

  get length(): number {
    return this.samples.length;
  }

  /** A snapshot that includes the latest sample even if it falls between spacing points. */
  recording(): Recording {
    const samples = this.pendingTail ? [...this.samples, this.pendingTail] : this.samples.slice();
    return { samples, truncated: this.truncated };
  }

  /** Live view without copying (do not mutate). */
  view(): readonly FlightSample[] {
    return this.samples;
  }
}

/** Index of the last sample with t ≤ time (0 if time is before the first). */
export function indexAt(samples: readonly FlightSample[], time: number): number {
  let lo = 0;
  let hi = samples.length - 1;
  if (hi < 0) return -1;
  if (time >= samples[hi]!.t) return hi;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (samples[mid]!.t <= time) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function sampleAt(r: Recording, time: number): FlightSample {
  const i = indexAt(r.samples, time);
  if (i < 0) throw new Error(t('error.emptyReplay'));
  return r.samples[i]!;
}
