import type { FlightSample } from '../sim/sample';

export type SoundEvent = 'arm' | 'disarm' | 'release' | 'phase' | 'quarter' | 'complete' | 'fail' | 'crash';

/** What the sounds depend on, read from the displayed sample (live or replay alike). */
export interface SoundState {
  t: number;
  armed: boolean;
  crashed: boolean;
  phase: string;
  quarter: number; // completed 90° steps of pitch rotation since the attempt started
}

export const MAX_STEP_MS = 250; // a bigger jump (seek, reset) is not "something happened"

export function soundState(s: FlightSample, armed: boolean, rotation0: number): SoundState {
  return { t: s.t, armed, crashed: s.state.crashed, phase: s.phase, quarter: Math.floor(Math.abs(s.rotation.pitch - rotation0) / 90) };
}

/** Events between two consecutive displayed states. Pure, so the same replay sounds the same. */
export function soundEvents(prev: SoundState | null, cur: SoundState): SoundEvent[] {
  if (!prev || cur.t < prev.t || cur.t - prev.t > MAX_STEP_MS) return [];
  const out: SoundEvent[] = [];
  if (!prev.armed && cur.armed) out.push('arm');
  if (prev.armed && !cur.armed && !cur.crashed) out.push('disarm');
  if (prev.phase === 'held' && cur.phase !== 'held') out.push('release');
  if (prev.phase !== cur.phase && ['entry', 'rotate', 'recover'].includes(cur.phase)) out.push('phase');
  if (cur.quarter > prev.quarter && cur.quarter <= 4) out.push('quarter');
  if (!prev.crashed && cur.crashed) out.push('crash');
  else if (prev.phase !== 'failed' && cur.phase === 'failed') out.push('fail');
  if (prev.phase !== 'done' && cur.phase === 'done') out.push('complete');
  return out;
}

export interface MotorTone {
  freq: number; // Hz, motor whine fundamental
  gain: number; // 0..1
  wind: number; // 0..1, airflow noise
}

/** Motor rpm ∝ √thrust (thrust ∝ rpm²), so the whine pitch follows √(thrust share). */
export function motorTone(thrust: number, maxThrust: number, armed: boolean, speed: number): MotorTone {
  const share = Math.max(0, Math.min(1, thrust / maxThrust));
  return {
    freq: 110 + 520 * Math.sqrt(share),
    gain: armed ? 0.12 + 0.5 * Math.sqrt(share) : 0,
    wind: Math.min(1, speed / 25),
  };
}
