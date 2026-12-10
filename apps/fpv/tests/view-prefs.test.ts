import { describe, expect, it } from 'vitest';
import { Display } from '../src/app/display';
import { DEFAULT_VIEW_PREFS, loadViewPrefs, VIEW_PREFS_KEY, viewPrefsSaver } from '../src/ui/view-prefs';
import { AttemptLog, type Attempt } from '../src/training/attempt-log';
import { DEFAULT_DRONE } from '../src/config/drone';
import { generateDemo } from '../src/maneuvers/demo';
import { BACKFLIP } from '../src/maneuvers/backflip';
import { ARENAS } from '../src/physics/arena';
import { CONFIG } from './helpers';

const memory = () => {
  const map = new Map<string, string>();
  return { map, store: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) } };
};

describe('remembered view choices', () => {
  it('defaults: chase view 5 m behind, Angle mode, dome, 1× replay', () => {
    // CREAFLY：教室預設（原版 top-side／2／angle／dome）
    expect(loadViewPrefs(null, '')).toEqual({ view: 'chase', chaseDistance: 5, chaseHeight: 1, droneScale: 3, flightMode: 'dji-p', arena: 'grass', replaySpeed: 1, shadows: true });
  });

  it('a change is stored and comes back on the next load', () => {
    const { store } = memory();
    const prefs = loadViewPrefs(store, '');
    viewPrefsSaver(store, prefs)({ view: 'side', chaseDistance: 8, flightMode: 'acro', arena: 'grass', replaySpeed: 0.25 });
    expect(loadViewPrefs(store, '')).toMatchObject({ view: 'side', chaseDistance: 8, flightMode: 'acro', arena: 'grass', replaySpeed: 0.25 });
  });

  it('keeps valid fields of a damaged copy, defaults the rest; unreadable data gives the defaults', () => {
    const { map, store } = memory();
    map.set(VIEW_PREFS_KEY, JSON.stringify({ view: 'moon', chaseDistance: 99, flightMode: 'horizon', arena: 'gym', replaySpeed: 3 }));
    expect(loadViewPrefs(store, '')).toEqual({ ...DEFAULT_VIEW_PREFS, flightMode: 'horizon', arena: 'gym' });
    map.set(VIEW_PREFS_KEY, '{oops');
    expect(loadViewPrefs(store, '')).toEqual(DEFAULT_VIEW_PREFS);
  });

  it('shadows are on by default and a switched-off choice is remembered', () => {
    const { map, store } = memory();
    viewPrefsSaver(store, loadViewPrefs(store, ''))({ shadows: false });
    expect(loadViewPrefs(store, '').shadows).toBe(false);
    map.set(VIEW_PREFS_KEY, JSON.stringify({ shadows: 'no' }));
    expect(loadViewPrefs(store, '').shadows).toBe(true);
  });

  it('URL parameters override the stored choices', () => {
    const { store } = memory();
    viewPrefsSaver(store, loadViewPrefs(store, ''))({ arena: 'grass', view: 'side' });
    expect(loadViewPrefs(store, '?arena=gym&view=los&flight=acro')).toMatchObject({ arena: 'gym', view: 'los', flightMode: 'acro' });
    expect(loadViewPrefs(store, '?arena=nowhere')).toMatchObject({ arena: 'grass' });
  });
});

describe('replay speed', () => {
  it('stays as chosen when another attempt is replayed', () => {
    const log = new AttemptLog();
    const run = generateDemo(BACKFLIP, BACKFLIP.demo, CONFIG);
    const add = (): Attempt => log.add({ skill: null, mode: null, segment: null, mistake: null, recording: { samples: run.samples, truncated: false }, releasedT: 0,
      demoOffset: null, demo: null, drone: DEFAULT_DRONE, arena: ARENAS.grass });
    const saved: number[] = [];
    const display = new Display(1, (s) => saved.push(s));
    display.replay(add());
    display.setSpeed(0.25);
    display.replay(add());
    expect(display.playback?.speed).toBe(0.25);
    expect(saved).toEqual([0.25]);
    expect(new Display(0.5).playback).toBeNull();
  });
});
