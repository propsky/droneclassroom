import { hoverStick } from '../fc/command';
import { tOr } from '../i18n/i18n';
import { DRILL_MISTAKES, drillDemo, drillMistake } from '../drills/drill-demo';
import { DrillRun } from '../drills/drill-run';
import { sideFor } from '../drills/drills';
import { drillName } from '../drills/text';
import type { DrillDef } from '../drills/types';
import type { HasCourse, Level, Skill, SkillRun } from './types';

/** A path drill (Level 1, or a path trick such as Orbit) as a skill: held mid-air at its start, judged by its course evaluation. */
export function drillSkill(def: DrillDef, level: Level = 1): Skill {
  return {
    id: def.id,
    level,
    venue: 'grass', // the trees are the references
    kind: 'path',
    name: () => drillName(def.id),
    description: () => tOr(`skill.${def.id}.desc`, ''),
    modes: ['demo', 'practice'],
    sides: def.sides,
    suitability: 'full',
    mistakes: () => (DRILL_MISTAKES[def.id] ?? []).map((id) => { const name = drillMistake(def.id, id)!.name; return { id, name, fails: true, phase: null, hint: name }; }),
    configure(ctx): SkillRun & HasCourse {
      const run = new DrillRun(def, sideFor(def, ctx.side), ctx.arena.start);
      const config = { drone: ctx.drone, arena: ctx.arena, fc: ctx.fc, flight: ctx.flight };
      return {
        start: { state: run.startState(), held: true, releaseThrottle: hoverStick(ctx.fc, ctx.drone) },
        judge: (samples) => ({ ...run.evaluate(samples), phase: null, flags: [], insights: [] }),
        demo: (mistake) => drillDemo(run, mistake, config),
        marks: () => run.marks(),
      };
    },
  };
}
