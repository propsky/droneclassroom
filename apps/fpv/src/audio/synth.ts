import { t } from '../i18n/i18n';
import type { MotorTone, SoundEvent } from './sound-events';

const DETUNE = [1, 1.013, 0.987, 1.021]; // four motors never spin at exactly the same rpm → beating
const SMOOTH_S = 0.04; // parameter glide so the whine does not click

/** All sounds are synthesized with Web Audio (no audio files). Created on the first user gesture. */
export class Synth {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private motors: OscillatorNode[] = [];
  private motorGain!: GainNode;
  private motorFilter!: BiquadFilterNode;
  private windGain!: GainNode;
  private noise!: AudioBuffer;
  private volume = 0.6;
  private enabled = true;

  /** Must run inside a click/keydown handler (browser autoplay rules). Throws if Web Audio is missing. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    if (typeof AudioContext === 'undefined') throw new Error(t('error.noWebAudio'));
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.connect(ctx.destination);
    this.applyVolume();
    this.motorFilter = ctx.createBiquadFilter();
    this.motorFilter.type = 'lowpass';
    this.motorGain = ctx.createGain();
    this.motorGain.gain.value = 0;
    this.motorFilter.connect(this.motorGain).connect(this.master);
    this.motors = DETUNE.map(() => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.connect(this.motorFilter);
      o.start();
      return o;
    });
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const wind = ctx.createBufferSource();
    wind.buffer = this.noise;
    wind.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 700;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    wind.connect(band).connect(this.windGain).connect(this.master);
    wind.start();
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.applyVolume();
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    this.applyVolume();
  }

  /** Continuous motor whine and wind; null = silence (paused, replay stopped). */
  setMotor(tone: MotorTone | null): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const t = tone ?? { freq: 110, gain: 0, wind: 0 };
    this.motors.forEach((o, i) => o.frequency.setTargetAtTime(t.freq * DETUNE[i]!, now, SMOOTH_S));
    this.motorFilter.frequency.setTargetAtTime(900 + t.freq * 4, now, SMOOTH_S);
    this.motorGain.gain.setTargetAtTime(t.gain * 0.18, now, SMOOTH_S);
    this.windGain.gain.setTargetAtTime(t.wind * 0.35, now, 0.15);
  }

  play(e: SoundEvent): void {
    if (!this.ctx || !this.enabled) return;
    const at = this.ctx.currentTime;
    switch (e) {
      case 'arm': return this.beeps([880, 1320], at);
      case 'disarm': return this.beeps([1320, 880], at);
      case 'release': return this.beep(1046, at, 0.09, 'triangle', 0.25);
      case 'phase': return this.beep(660, at, 0.07, 'triangle', 0.22);
      case 'quarter': return this.beep(1568, at, 0.03, 'sine', 0.18);
      case 'complete': return this.beeps([523, 659, 784, 1046], at, 0.09, 'triangle');
      case 'fail': return this.beep(140, at, 0.45, 'square', 0.18);
      case 'crash': return this.crash(at);
    }
  }

  private applyVolume(): void {
    if (this.ctx) this.master.gain.setTargetAtTime(this.enabled ? this.volume : 0, this.ctx.currentTime, 0.02);
  }

  private beeps(freqs: number[], at: number, step = 0.1, type: OscillatorType = 'square'): void {
    freqs.forEach((f, i) => this.beep(f, at + i * step, step * 0.8, type, 0.16));
  }

  private beep(freq: number, at: number, dur: number, type: OscillatorType, gain: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(this.master);
    o.start(at);
    o.stop(at + dur + 0.02);
  }

  private crash(at: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(4000, at);
    lp.frequency.exponentialRampToValueAtTime(150, at + 0.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.9, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.6);
    src.connect(lp).connect(g).connect(this.master);
    src.start(at);
    src.stop(at + 0.65);
    this.beep(70, at, 0.3, 'sine', 0.6); // body thump
  }
}
