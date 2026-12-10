import { describe, expect, it } from 'vitest';
import { attemptEvents, calibrationEvent, errorEvent, skillSelectEvent } from '../src/usage/events';
import { CONSENT_KEY, createTracking, type Loader } from '../src/usage/consent';
import { skillById } from '../src/skills/catalog';
import type { Attempt } from '../src/training/attempt-types';

const store = (init: Record<string, string> = {}) => {
  const map = new Map(Object.entries(init));
  return { map, s: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) } };
};
const recorder = () => {
  const sent: [string, unknown][] = [];
  const loads: { id: string; debug: boolean }[] = [];
  let stopped = 0;
  const load: Loader = (id, debug) => { loads.push({ id, debug }); return { event: (n, p) => void sent.push([n, p]), stop: () => void stopped++ }; };
  return { sent, loads, load, stops: () => stopped };
};
const SITE = { hostname: 'adisonstudio.github.io', search: '' };

describe('statistics consent', () => {
  it('loads and sends nothing before the visitor allows it', () => {
    const r = recorder();
    const tr = createTracking('G-X', store().s, SITE, r.load);
    expect(tr.consent()).toBeNull();
    tr.analytics.event('skill_select');
    expect(r.loads).toHaveLength(0);
    expect(r.sent).toHaveLength(0);
  });

  it('allowing loads GA4 once and sends; withdrawing stops it; the choice is remembered', () => {
    const r = recorder();
    const { s, map } = store();
    const tr = createTracking('G-X', s, SITE, r.load);
    tr.setConsent('granted');
    tr.setConsent('granted');
    tr.analytics.event('skill_select', { skill_id: 'hover' });
    expect(r.loads).toEqual([{ id: 'G-X', debug: false }]);
    expect(r.sent).toEqual([['skill_select', { skill_id: 'hover' }]]);
    tr.setConsent('denied');
    tr.analytics.event('skill_select');
    expect(r.stops()).toBe(1);
    expect(r.sent).toHaveLength(1);
    expect(map.get(CONSENT_KEY)).toBe('denied');
  });

  it('a stored "allow" loads at once; ?debug_mode=1 turns on DebugView', () => {
    const r = recorder();
    createTracking('G-X', store({ [CONSENT_KEY]: 'granted' }).s, { ...SITE, search: '?debug_mode=1' }, r.load);
    expect(r.loads).toEqual([{ id: 'G-X', debug: true }]);
  });

  it('off on a local machine, without an ID, and with ?track=0 (remembered)', () => {
    const r = recorder();
    expect(createTracking('G-X', store({ [CONSENT_KEY]: 'granted' }).s, { hostname: 'localhost', search: '' }, r.load).enabled).toBe(false);
    expect(createTracking(null, store().s, SITE, r.load).enabled).toBe(false);
    const { s, map } = store({ [CONSENT_KEY]: 'granted' });
    expect(createTracking('G-X', s, { ...SITE, search: '?track=0' }, r.load).consent()).toBe('denied');
    expect(map.get(CONSENT_KEY)).toBe('denied');
    expect(r.loads).toHaveLength(0);
  });
});

describe('statistics events carry ids and results only', () => {
  const ctx = { lang: 'zh-TW', stickMode: 2, inputType: 'radio' as const };
  const attempt = (success: boolean, over: Partial<Attempt> = {}): Attempt => ({
    mode: 'practice', imported: false, skill: { id: 'orbit', side: 'left' },
    result: { done: true, success, phase: null, flags: success ? [] : ['crashed'], insights: [], step: null,
      checks: [{ id: 'laps', value: 2, unit: '', target: '', ok: true }, { id: 'radius', value: 3, unit: 'm', target: '', ok: success }] },
    recording: { samples: [{ input: { mode: 'angle' } }], truncated: false }, ...over,
  } as unknown as Attempt);

  it('a finished practice attempt: result and the checks that failed', () => {
    expect(attemptEvents(attempt(false), false, { recent: [false], passed: false }, ctx)).toEqual([{ name: 'attempt_finish', params: {
      skill_id: 'orbit', side: 'left', flight_mode: 'angle', lang: 'zh-TW', success: false, failed_checks: 'crashed,radius', stick_mode: 2, input_type: 'radio',
    } }]);
  });

  it('skill_passed only on the attempt that first makes it pass', () => {
    const passed = { recent: [true, true, true], passed: true };
    expect(attemptEvents(attempt(true), false, passed, ctx).map((e) => e.name)).toEqual(['attempt_finish', 'skill_passed']);
    expect(attemptEvents(attempt(true), true, passed, ctx).map((e) => e.name)).toEqual(['attempt_finish']);
  });

  it('demos, unfinished and imported attempts are not reported', () => {
    expect(attemptEvents(attempt(true, { mode: 'demo' }), false, null, ctx)).toEqual([]);
    expect(attemptEvents(attempt(true, { imported: true }), false, null, ctx)).toEqual([]);
  });

  it('skill choice, calibration and errors', () => {
    expect(skillSelectEvent({ skill: skillById('hover'), mode: 'demo', mistake: 'oscillation', side: 'right' }, ctx).params)
      .toEqual({ skill_id: 'hover', level: 1, mode: 'demo', side: '', mistake: 'oscillation', lang: 'zh-TW' });
    expect(skillSelectEvent({ skill: null, mode: 'demo', mistake: null, side: null }, ctx).params.skill_id).toBe('free');
    expect(calibrationEvent('saved', 'x'.repeat(150)).params.device).toHaveLength(100);
    expect(errorEvent(new TypeError('boom')).params.message).toBe('TypeError: boom');
  });
});
