export const RATE_WINDOW_MS = 3000;
export const IDLE_GAP_MS = 250; // longer gaps mean the sticks were still, not a slow link
export const SLOW_INTERVAL_MS = 15;
const MIN_GAPS = 5;

export interface RateReading {
  meanIntervalMs: number;
  hz: number;
  slow: boolean; // mean interval above SLOW_INTERVAL_MS
}

/** Measures how often the device delivers new samples (not how often we poll). */
export class RateMeter {
  private arrivals: number[] = [];
  private lastDeviceT: number | null = null;

  /** Call on every poll; only a changed device timestamp counts as a new sample. */
  observe(deviceT: number, now: number): void {
    if (deviceT === this.lastDeviceT) return;
    this.lastDeviceT = deviceT;
    this.arrivals.push(now);
  }

  reset(): void {
    this.arrivals = [];
    this.lastDeviceT = null;
  }

  /** Null until enough moving samples are seen in the window. */
  reading(now: number): RateReading | null {
    this.arrivals = this.arrivals.filter((t) => now - t < RATE_WINDOW_MS);
    const gaps: number[] = [];
    for (let i = 1; i < this.arrivals.length; i++) {
      const gap = this.arrivals[i]! - this.arrivals[i - 1]!;
      if (gap <= IDLE_GAP_MS) gaps.push(gap);
    }
    if (gaps.length < MIN_GAPS) return null;
    const meanIntervalMs = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    return { meanIntervalMs, hz: 1000 / meanIntervalMs, slow: meanIntervalMs > SLOW_INTERVAL_MS };
  }
}
