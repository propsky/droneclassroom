import { t } from '../i18n/i18n';
import { durationMs, endT, sampleAt, startT, type Recording } from './recording';
import type { FlightSample } from '../sim/sample';

export const PLAYBACK_SPEEDS = [0.1, 0.25, 0.5, 1, 2] as const;

/** Plays a recording by time. Every panel reads `sample`, so they stay in sync. */
export class Player {
  private time: number;
  playing = false;
  speed = 1;

  constructor(readonly recording: Recording) {
    if (recording.samples.length === 0) throw new Error(t('error.emptyReplay'));
    this.time = startT(recording);
  }

  get t(): number {
    return this.time;
  }

  get relativeT(): number {
    return this.time - startT(this.recording);
  }

  get duration(): number {
    return durationMs(this.recording);
  }

  get sample(): FlightSample {
    return sampleAt(this.recording, this.time);
  }

  get atEnd(): boolean {
    return this.time >= endT(this.recording);
  }

  /** Advances by real elapsed time × speed; stops at the end. */
  tick(realDtMs: number): void {
    if (!this.playing) return;
    this.seek(this.time + realDtMs * this.speed);
    if (this.atEnd) this.playing = false;
  }

  seek(t: number): void {
    this.time = Math.max(startT(this.recording), Math.min(endT(this.recording), t));
  }

  togglePlay(): void {
    if (this.atEnd) this.restart();
    this.playing = !this.playing;
  }

  restart(): void {
    this.time = startT(this.recording);
  }
}
