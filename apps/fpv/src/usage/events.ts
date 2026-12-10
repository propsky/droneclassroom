import type { Skill } from '../skills/types';
import type { Attempt } from '../training/attempt-types';
import type { SkillProgress } from '../training/progress';

/**
 * Usage statistics as events: which skills are chosen, how practice attempts end, which checks fail,
 * whether calibration works. Only ids, modes and results — no personal data, settings or flight data.
 */
export type Params = Record<string, string | number | boolean>;
export interface Analytics { event(name: string, params?: Params): void }
export const NO_ANALYTICS: Analytics = { event: () => {} };

export interface EventContext { lang: string; stickMode: number; inputType: 'keyboard' | 'radio' }
export interface AnalyticsEvent { name: string; params: Params }

const MAX_TEXT = 100; // GA4 parameter values are cut at 100 characters
const short = (s: string) => s.slice(0, MAX_TEXT);

export function skillSelectEvent(c: { skill: Skill | null; mode: string; mistake: string | null; side: string | null }, ctx: EventContext): AnalyticsEvent {
  return {
    name: 'skill_select',
    params: {
      skill_id: c.skill?.id ?? 'free', level: c.skill?.level ?? 0, mode: c.skill ? c.mode : 'free', side: c.skill?.sides ? c.side ?? '' : '', mistake: c.mistake ?? '', lang: ctx.lang,
    },
  };
}

/** A finished practice attempt; also `skill_passed` when it made the skill pass for the first time. */
export function attemptEvents(a: Attempt, passedBefore: boolean, after: SkillProgress | null, ctx: EventContext): AnalyticsEvent[] {
  if (!a.skill || !a.result?.done || a.mode !== 'practice' || a.imported) return [];
  const flightMode = a.recording.samples[0]?.input.mode ?? 'acro';
  const failed = [...a.result.flags, ...a.result.checks.filter((c) => !c.ok).map((c) => c.id)];
  const common = { skill_id: a.skill.id, side: a.skill.side, flight_mode: flightMode, lang: ctx.lang };
  const events: AnalyticsEvent[] = [{
    name: 'attempt_finish',
    params: { ...common, success: a.result.success, failed_checks: short(failed.join(',')), stick_mode: ctx.stickMode, input_type: ctx.inputType },
  }];
  if (after?.passed && !passedBefore) events.push({ name: 'skill_passed', params: common });
  return events;
}

export const calibrationEvent = (result: 'saved' | 'cancelled', device: string): AnalyticsEvent =>
  ({ name: result === 'saved' ? 'calibration_done' : 'calibration_cancel', params: { device: short(device) } });

export const errorEvent = (e: unknown): AnalyticsEvent =>
  ({ name: 'error', params: { message: short(e instanceof Error ? `${e.name}: ${e.message}` : String(e)) } });
