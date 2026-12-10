import { describe, expect, it } from 'vitest';
import { DEFAULT_DRONE } from '../src/config/drone';
import { DEFAULT_SETTINGS, exportSettings, importSettings } from '../src/config/settings';
import { loadSettings, saveSettings, SETTINGS_KEY } from '../src/config/settings-store';
import { hoverStick } from '../src/fc/command';
import { axisRate, BETAFLIGHT_DEFAULT, maxRate, rateTarget, type RateProfile, type RatesType } from '../src/fc/rates';
import { DEFAULT_THROTTLE, stickFor, throttleCurve } from '../src/fc/throttle';
import { NEUTRAL } from '../src/sim/input-timeline';
import { Player } from '../src/record/player';
import { Recorder } from '../src/record/recording';
import { generateDemo } from '../src/maneuvers/demo';
import { BACKFLIP } from '../src/maneuvers/backflip';
import { CONFIG, FC } from './helpers';

/** Betaflight Actual rates, written out independently for the comparison. */
const bf = (u: number, center: number, max: number, expo: number) =>
  u * center + Math.max(0, max - center) * Math.abs(u) * (u ** 5 * expo + u * (1 - expo));
const profile = (type: RatesType, rcRate: number, rate: number, expo: number, quickRcExpo = false): RateProfile =>
  ({ name: 't', type, quickRcExpo, roll: { rcRate, rate, expo }, pitch: { rcRate, rate, expo }, yaw: { rcRate, rate, expo } });

describe('Actual rates (Betaflight formula)', () => {
  it.each([
    [70, 670, 0], [70, 670, 0.54], [200, 900, 0.3], [400, 300, 0.2],
  ])('matches Betaflight within 1%% for center %i, max %i, expo %f', (c, m, e) => {
    for (let u = -1; u <= 1.0001; u += 0.05) {
      const want = bf(u, c, m, e);
      expect(Math.abs(axisRate(u, profile('actual', c, m, e), 'pitch') - want)).toBeLessThanOrEqual(Math.abs(want) * 0.01 + 1e-9);
    }
  });

  it('reaches the max rate at full stick and the centre sensitivity near centre', () => {
    expect(axisRate(1, BETAFLIGHT_DEFAULT, 'pitch')).toBe(670);
    expect(axisRate(-1, BETAFLIGHT_DEFAULT, 'pitch')).toBe(-670);
    expect(axisRate(0.01, BETAFLIGHT_DEFAULT, 'pitch') / 0.01).toBeCloseTo(76, 0); // 70 + tiny curve
    expect(axisRate(0.5, profile('actual', 70, 670, 0.5), 'pitch')).toBeCloseTo(114.6875);
  });

  it('pulling the pitch stick back pitches the nose up (backflip direction)', () => {
    expect(rateTarget({ ...NEUTRAL, pitch: -1 }, BETAFLIGHT_DEFAULT).x).toBeGreaterThan(0);
  });
});

describe('other Betaflight rates types, in Configurator units', () => {
  it('full-stick rates match the hand-worked firmware formulas', () => {
    expect(maxRate(profile('betaflight', 1, 0.7, 0), 'roll')).toBeCloseTo(200 / 0.3, 1); // 667, Configurator "Max Vel"
    expect(maxRate(profile('betaflight', 2.5, 0, 0), 'roll')).toBeCloseTo(200 * (2.5 + 14.54 * 0.5), 1); // RC rate above 2
    expect(maxRate(profile('kiss', 1, 0.7, 0), 'roll')).toBeCloseTo(2000 * 0.1 / 0.3, 1);
    expect(maxRate(profile('quick', 1, 670, 0), 'roll')).toBeCloseTo(670, 1);
    expect(maxRate(profile('raceflight', 370, 80, 50), 'roll')).toBeCloseTo(370 * 1.8, 1);
    expect(maxRate(profile('betaflight', 2.55, 1, 0), 'roll')).toBe(1998); // setpoint limit
  });

  it('centre sensitivity and expo behave as in the firmware', () => {
    expect(axisRate(0.01, profile('quick', 1, 670, 0), 'roll') / 0.01).toBeCloseTo(200, -1); // RC rate 1.00 = 200 °/s slope
    expect(axisRate(0.5, profile('betaflight', 1, 0, 0.5), 'roll')).toBeCloseTo(200 * (0.5 * 0.125 * 0.5 + 0.5 * 0.5), 6);
    expect(axisRate(0.5, profile('raceflight', 400, 0, 100), 'roll')).toBeCloseTo(400 * 0.5 * 0.25, 6); // full expo = u³
    const plain = axisRate(0.5, profile('quick', 1, 670, 0.5), 'roll');
    expect(axisRate(0.5, profile('quick', 1, 670, 0.5, true), 'roll')).not.toBeCloseTo(plain, 1); // quickrates_rc_expo changes the curve
    for (const type of ['betaflight', 'quick', 'kiss', 'raceflight'] as const) {
      const p = profile(type, type === 'raceflight' ? 370 : 1, type === 'quick' ? 670 : type === 'raceflight' ? 80 : 0.7, 0);
      for (let u = -1; u < 1; u += 0.1) expect(axisRate(u + 0.1, p, 'roll')).toBeGreaterThan(axisRate(u, p, 'roll')); // monotonic
      expect(axisRate(-0.6, p, 'roll')).toBeCloseTo(-axisRate(0.6, p, 'roll'), 9); // symmetric
    }
  });
});

describe('throttle curve', () => {
  it('is a straight line by default, in both curve versions', () => {
    for (const curve of ['bezier', 'legacy'] as const) {
      for (const x of [0, 0.25, 0.5, 0.9, 1]) expect(throttleCurve(x, { ...DEFAULT_THROTTLE, curve })).toBeCloseTo(x);
    }
  });

  it('expo flattens the curve around mid; 2025.12 hover lifts the mid point; 4.5 matches its formula', () => {
    const flat = { ...DEFAULT_THROTTLE, mid: 0.4, hover: 0.4, expo: 1 };
    expect(throttleCurve(0.4, flat)).toBeCloseTo(0.4, 2);
    const slope = (s: typeof flat) => (throttleCurve(0.45, s) - throttleCurve(0.35, s)) / 0.1;
    expect(slope(flat)).toBeLessThan(0.4);
    expect(throttleCurve(5 / 11, { ...DEFAULT_THROTTLE, mid: 5 / 11, hover: 0.35 })).toBeCloseTo(0.35, 5); // a table point (12 points, i/11)
    expect(throttleCurve(0.5, { ...DEFAULT_THROTTLE, hover: 0.35 })).toBeLessThan(0.4); // between points: interpolated, as in the firmware
    const legacy = { ...DEFAULT_THROTTLE, curve: 'legacy' as const, mid: 0.5, expo: 1 };
    expect(throttleCurve(0.6, legacy)).toBeCloseTo(0.5 + 0.1 * (0.1 * 0.1) / (0.5 * 0.5), 6); // table point
  });

  it('throttle limit scales or clips the output', () => {
    expect(throttleCurve(1, { ...DEFAULT_THROTTLE, limitType: 'scale', limitPercent: 80 })).toBeCloseTo(0.8);
    expect(throttleCurve(0.5, { ...DEFAULT_THROTTLE, limitType: 'scale', limitPercent: 80 })).toBeCloseTo(0.4);
    expect(throttleCurve(0.5, { ...DEFAULT_THROTTLE, limitType: 'clip', limitPercent: 80 })).toBeCloseTo(0.5);
    expect(throttleCurve(1, { ...DEFAULT_THROTTLE, limitType: 'clip', limitPercent: 80 })).toBeCloseTo(0.8);
    expect(throttleCurve(1, { ...DEFAULT_THROTTLE, limitType: 'off', limitPercent: 80 })).toBeCloseTo(1);
  });

  it('changes the throttle needed to hover', () => {
    expect(hoverStick(FC, DEFAULT_DRONE)).toBeCloseTo(0.329, 2);
    const low = { ...FC, throttle: { ...DEFAULT_THROTTLE, limitType: 'scale' as const, limitPercent: 60 } };
    expect(hoverStick(low, DEFAULT_DRONE)).toBeGreaterThan(0.5);
    expect(stickFor(0.3, { ...DEFAULT_THROTTLE, mid: 0.3, hover: 0.3, expo: 0.6 })).toBeCloseTo(0.3, 2);
  });
});

describe('settings', () => {
  it('export then import gives the same settings', () => {
    const custom = { ...DEFAULT_SETTINGS, activeProfile: 2, throttle: { curve: 'legacy' as const, mid: 0.4, hover: 0.45, expo: 0.3, limitType: 'clip' as const, limitPercent: 90 } };
    expect(importSettings(exportSettings(custom))).toEqual(custom);
  });

  it('rejects bad files with a reason', () => {
    expect(() => importSettings('{')).toThrow(/JSON/);
    expect(() => importSettings(JSON.stringify({ ...DEFAULT_SETTINGS, version: 99 }))).toThrow(/版本/);
    const bad = { ...DEFAULT_SETTINGS, rateProfiles: [{ ...BETAFLIGHT_DEFAULT, roll: { rcRate: 70, rate: 5000, expo: 0 } }, ...DEFAULT_SETTINGS.rateProfiles.slice(1)] };
    expect(() => importSettings(JSON.stringify(bad))).toThrow(/roll/);
  });

  it('upgrades version-1 settings without losing the values', () => {
    const v1 = { version: 1, activeProfile: 0, camera: DEFAULT_SETTINGS.camera, throttle: { mid: 0.4, expo: 0.2, min: 0, max: 0.8 },
      rateProfiles: [0, 1, 2].map((i) => ({ name: `p${i}`, type: i === 1 ? 'linear' : 'actual', roll: { center: 80, max: 700, expo: 0.3 }, pitch: { center: 80, max: 700, expo: 0.3 }, yaw: { center: 80, max: 700, expo: 0.3 } })) };
    const s2 = importSettings(JSON.stringify(v1));
    expect(s2.version).toBe(2);
    expect(s2.rateProfiles[0]!.roll).toEqual({ rcRate: 80, rate: 700, expo: 0.3 });
    expect(maxRate(s2.rateProfiles[1]!, 'roll')).toBe(700); // linear keeps its full-stick rate
    expect(s2.throttle).toEqual({ curve: 'bezier', mid: 0.4, hover: 0.4, expo: 0.2, limitType: 'scale', limitPercent: 80 });
  });

  it('survives a reload, and a damaged copy is kept aside', () => {
    const map = new Map<string, string>();
    const store = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) };
    const custom = { ...DEFAULT_SETTINGS, activeProfile: 1 };
    saveSettings(store, custom);
    expect(loadSettings(store)).toEqual({ settings: custom, problem: null });
    map.set(SETTINGS_KEY, '{oops');
    expect(loadSettings(store).problem).toMatch(/無效/);
    expect(map.get(`${SETTINGS_KEY}.invalid`)).toBe('{oops');
  });
});

describe('recording and replay', () => {
  const run = generateDemo(BACKFLIP, BACKFLIP.demo, CONFIG);
  const rec = new Recorder();
  for (const s of run.samples) rec.push(s);
  const recording = rec.recording();

  it('keeps one sample every 8 ms plus the newest one', () => {
    expect(recording.samples.length).toBeGreaterThan(run.samples.length / 4 - 2);
    expect(recording.samples.at(-1)).toBe(run.samples.at(-1));
  });

  it('plays, pauses, changes speed and seeks without leaving the recording', () => {
    const p = new Player(recording);
    p.togglePlay();
    p.speed = 0.5;
    p.tick(1000);
    expect(p.relativeT).toBeCloseTo(500, -1);
    p.togglePlay();
    p.tick(1000);
    expect(p.relativeT).toBeCloseTo(500, -1);
    p.seek(1e9);
    expect(p.atEnd).toBe(true);
    expect(p.sample).toBe(recording.samples.at(-1));
    p.seek(-5);
    expect(p.sample).toBe(recording.samples[0]);
  });
});
