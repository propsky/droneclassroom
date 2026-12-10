import { pilotRates } from '../fc/rates';
import type { FlightSample } from '../sim/sample';

const TOLERANCE_DEG = 0.5; // a flip that stops at 359.9° still gets its 360° ghost

export interface Ghost {
  angle: number; // deg into the flip: 0, 45, … 360
  sample: FlightSample; // the recorded state at that angle (pose comes straight from the simulation)
}

/**
 * Samples where the flip passed each `stepDeg` mark, by the pitch-rate integral over the window
 * (first sample = 0°). The 0° ghost is where the rotation started (rate above `startRateDps`).
 */
export function ghostSamples(samples: readonly FlightSample[], stepDeg: number, startRateDps: number, direction?: 1 | -1): Ghost[] {
  const rate = (s: FlightSample) => pilotRates(s.state.omega).pitch;
  const startIdx = samples.findIndex((s) => (direction ? direction * rate(s) : Math.abs(rate(s))) > startRateDps);
  if (startIdx < 0) return [];
  const start = samples[startIdx]!;
  const dir = direction ?? (Math.sign(rate(start)) as 1 | -1);
  const ghosts: Ghost[] = [{ angle: 0, sample: start }];
  const p0 = samples[0]!.rotation.pitch;
  let next = stepDeg;
  for (let i = startIdx + 1; i < samples.length && next <= 360; i++) {
    const s = samples[i]!;
    if (dir * (s.rotation.pitch - p0) >= next - TOLERANCE_DEG) {
      ghosts.push({ angle: next, sample: s });
      next += stepDeg;
    }
  }
  return ghosts;
}
