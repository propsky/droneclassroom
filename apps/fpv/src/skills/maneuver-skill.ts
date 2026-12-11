import { lossLabel } from '../analysis/altitude-loss';
import { hoverStick } from '../fc/command';
import { atLeast, atMost } from '../drills/geometry';
import type { Check } from '../drills/types';
import { t } from '../i18n/i18n';
import { maneuverStart } from '../maneuvers/demo';
import type { FlightSample } from '../sim/sample';
import { evaluate, type Evaluation } from '../maneuvers/evaluate';
import { DemoRuns, effectiveManeuver, segmentStart } from '../maneuvers/setup';
import { maneuverDescription, maneuverName, mistakeHint, mistakeName, phaseText } from '../maneuvers/text';
import { ManeuverTracker, type TrackerView } from '../maneuvers/phases';
import type { ManeuverDef, PhaseId } from '../maneuvers/types';
import type { HasLiveTracking, HasPhases, HasSegments, Insight, Level, Skill, SkillKind, SkillResult, SkillRun } from './types';

const demos = new DemoRuns(); // shared: each demo is a full closed-loop flight

/** The evaluation as checks with targets (the values the metrics row has always shown). */
function checksOf(def: ManeuverDef, e: Evaluation): Check[] {
  const m = e.metrics;
  const th = def.thresholds;
  const execution: Check[] = [
    atLeast('rotation', m.totalRotationDeg, def.doneDeg, '°'),
    atMost('offAxis', Math.max(...Object.values(m.offAxisDeg)), th.offAxisDeg, '°'),
  ];
  if (m.releaseAngleDeg !== null) execution.push(atMost('release', m.releaseAngleDeg, th.releaseLateDeg, '°', `≤ ${th.releaseLateDeg}°`));
  const exit: Check[] = [atMost('maxLoss', m.maxLoss, th.maxLossM, 'm')];
  if (m.rotationDoneT !== null) exit.push(atMost('recovery', m.recoveryTimeMs ?? Number.POSITIVE_INFINITY, th.recoveryMs, 'ms', `≤ ${th.recoveryMs} ms`));
  return [...execution.map((c) => ({ ...c, group: 'execution' as const })), ...exit.map((c) => ({ ...c, group: 'exit' as const }))];
}

const insightsOf = (e: Evaluation): Insight[] => (e.loss.main
  ? [{ id: 'loss', text: t('met.cause', { cause: lossLabel(e.loss.main), g: e.loss.split.gravity.toFixed(1), t: e.loss.split.thrust.toFixed(1) }) }]
  : []);

/**
 * A data-defined maneuver (rotation tracking, phases, scripted flip demo) as a skill. Roll and yaw
 * tricks have both sides (left mirrors the direction); flips about pitch have none. Practice
 * starts held mid-air at the maneuver's start; segments start where the demo enters a phase.
 */
export function maneuverSkill(base: ManeuverDef, level: Level, kind: SkillKind): Skill {
  const sided = base.axis !== 'pitch'; // rolls and yaw spins go either way; flips do not
  return {
    id: base.id,
    level,
    kind,
    name: () => maneuverName(base),
    description: () => maneuverDescription(base),
    modes: ['demo', 'segment', 'practice'],
    sides: sided ? ['right', 'left'] : null,
    suitability: 'full',
    mistakes: () => (base.mistakes ?? []).map((m) => ({ id: m.id, name: mistakeName(base, m), fails: m.fails !== false, phase: m.phase, hint: mistakeHint(base, m) })),
    configure(ctx): SkillRun & HasPhases & HasSegments & HasLiveTracking {
      const mirrored = sided && ctx.side === 'left' ? { ...base, direction: -base.direction as 1 | -1 } : base; // left = the stick the other way
      const def = effectiveManeuver({
        maneuver: mirrored, startAltitude: ctx.startAltitude ?? base.start.altitude,
        demo: ctx.punchThrottle === undefined ? null : { ...base.demo, punchThrottle: ctx.punchThrottle },
      })!;
      const config = { drone: ctx.drone, arena: ctx.arena, fc: ctx.fc, flight: ctx.flight };
      const hover = hoverStick(ctx.fc, ctx.drone);
      let cache: { first: FlightSample | undefined; n: number; result: SkillResult } | null = null;
      const demo = (mistake: string | null) => demos.get(def, config, def.mistakes?.find((m) => m.id === mistake) ?? null);
      return {
        start: { state: maneuverStart(def, config), held: true, releaseThrottle: hover },
        judge(samples): SkillResult {
          if (!samples.length) return { done: false, success: false, phase: null, checks: [], flags: [], insights: [], step: null };
          if (cache && cache.first === samples[0] && cache.n === samples.length) return cache.result; // called every frame
          const tracker = new ManeuverTracker(def, hover);
          let view: TrackerView = tracker.view;
          for (const s of samples) view = tracker.feed(s, false, true);
          const e = evaluate(def, samples, view.status === 'Completed', ctx.drone, ctx.arena);
          const result = { done: view.finished, success: view.finished && e.passed, phase: view.phase, checks: checksOf(def, e), flags: e.flags, insights: insightsOf(e), step: view.failReason };
          cache = { first: samples[0], n: samples.length, result };
          return result;
        },
        demo,
        phases: def.phases.map((p) => ({ id: p.id, name: phaseText(def, p, 'name'), goal: phaseText(def, p, 'goal'), throttle: phaseText(def, p, 'throttle'), stick: phaseText(def, p, 'stick'), axis: def.axis })),
        track(segment) { // the live tracker; a segment starts it where the demo enters that phase
          const from = segment && segment !== 'prep' ? segmentStart(def, hover, demo(null), segment as PhaseId).from : undefined;
          return new ManeuverTracker(def, hover, from);
        },
        segmentStart(phase) {
          const s = segmentStart(def, hover, demo(null), phase as PhaseId);
          return { state: s.start, held: true, releaseThrottle: s.releaseThrottle, demoOffset: s.demoOffset };
        },
      };
    },
  };
}
