import { describe, expect, it } from 'vitest';
import { motorTone, soundEvents, type SoundState } from '../src/audio/sound-events';

const base: SoundState = { t: 1000, armed: false, crashed: false, phase: 'held', quarter: 0 };
const next = (prev: SoundState, change: Partial<SoundState>, dt = 16): SoundState => ({ ...prev, t: prev.t + dt, ...change });

describe('sound events', () => {
  it('beeps on arm, release, phase changes and every 90°', () => {
    const armed = next(base, { armed: true });
    expect(soundEvents(base, armed)).toEqual(['arm']);
    const released = next(armed, { phase: 'prep' });
    expect(soundEvents(armed, released)).toEqual(['release']);
    const entry = next(released, { phase: 'entry' });
    expect(soundEvents(released, entry)).toEqual(['phase']);
    expect(soundEvents(entry, next(entry, { quarter: 1 }))).toEqual(['quarter']);
    expect(soundEvents(entry, next(entry, { phase: 'done', quarter: 4 }))).toEqual(['quarter', 'complete']);
  });

  it('a crash is one impact sound, not also a failure buzz', () => {
    const flying = { ...base, armed: true, phase: 'rotate' };
    expect(soundEvents(flying, next(flying, { crashed: true, phase: 'failed' }))).toEqual(['crash']);
    expect(soundEvents(flying, next(flying, { phase: 'failed' }))).toEqual(['fail']);
  });

  it('stays quiet when the time jumps (seek, reset) or runs backwards', () => {
    const armed = next(base, { armed: true, quarter: 3 });
    expect(soundEvents(base, { ...armed, t: base.t + 5000 })).toEqual([]);
    expect(soundEvents(armed, { ...base, t: armed.t - 500 })).toEqual([]);
  });
});

describe('motor tone', () => {
  it('is silent when disarmed and rises in pitch and volume with thrust', () => {
    expect(motorTone(10, 58.9, false, 0).gain).toBe(0);
    const hover = motorTone(6.4, 58.9, true, 0);
    const full = motorTone(58.9, 58.9, true, 0);
    expect(full.freq).toBeGreaterThan(hover.freq);
    expect(full.gain).toBeGreaterThan(hover.gain);
    expect(motorTone(0, 58.9, true, 30).wind).toBe(1);
  });
});
