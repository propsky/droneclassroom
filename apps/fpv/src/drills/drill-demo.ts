import { tOr } from '../i18n/i18n';
import type { DemoRun } from '../maneuvers/demo';
import type { MistakeDef } from '../maneuvers/types';
import type { SimConfig } from '../sim/flight-sim';
import type { DrillRun } from './drill-run';
import { flyDrill } from './demo-pilot';
import { demoPlan } from './demo-plans';

/** Each drill's mistake versions (texts under skill.<id>.mistake.<m>). */
export const DRILL_MISTAKES: Readonly<Record<string, readonly string[]>> = {
  hover: ['oscillation', 'drift'],
  altitude: ['overshoot', 'hunting'],
  line: ['no-throttle', 'late-brake'],
  speed: ['no-decel'],
  sideways: ['over-roll'],
  reverse: ['confused', 'too-fast'],
  turns: ['wide', 'drift'],
  circle: ['spiral', 'uneven'],
  landing: ['chop', 'drift'],
  orbit: ['spiral', 'nose-off'],
};

const mistakes = new Map<string, MistakeDef>();

/** A drill mistake in the shape the demo display uses (no phases: the hint is the name). Same object per id. */
export function drillMistake(drillId: string, id: string | null): MistakeDef | null {
  if (!id || !DRILL_MISTAKES[drillId]?.includes(id)) return null;
  const key = `${drillId}.${id}`;
  if (!mistakes.has(key)) {
    const name = tOr(`skill.${drillId}.mistake.${id}`, id);
    mistakes.set(key, { id, name, phase: 'prep', hint: name, demo: {} });
  }
  return mistakes.get(key)!;
}

const cache = new Map<string, DemoRun>();

/** The drill flown by the demo pilot (correctly, or with a mistake); cached per settings. */
export function drillDemo(run: DrillRun, mistake: string | null, config: SimConfig): DemoRun {
  const key = JSON.stringify([run.def.id, run.side, mistake, config.fc, config.arena.id, run.origin, config.flight?.id]);
  let demo = cache.get(key);
  if (!demo) {
    if (cache.size > 12) cache.clear(); // settings changes make old runs useless
    const { plan, style } = demoPlan(run.def.id, run.side, mistake);
    demo = flyDrill(run, plan, style, config);
    cache.set(key, demo);
  }
  return demo;
}
