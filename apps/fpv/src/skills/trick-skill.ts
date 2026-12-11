import { hoverStick } from '../fc/command';
import { tOr } from '../i18n/i18n';
import type { DemoRun } from '../maneuvers/demo';
import { IDENTITY } from '../math/quat';
import { add, vec3 } from '../math/vec3';
import { airborneAt } from '../physics/state';
import type { FlightSample } from '../sim/sample';
import { judgeTrick } from '../tricks/judge';
import { flyTrick } from '../tricks/pilot';
import { orbitStart, TREES } from '../tricks/orbit';
import type { TrickDef } from '../tricks/types';
import type { Skill, SkillResult, SkillRun } from './types';

const demos = new Map<string, DemoRun>(); // each demo is a full closed-loop flight

/**
 * A step-defined Level 2–3 trick as a skill: held mid-air at its start height (moving forward at
 * its entry speed once released), judged by its goal, demonstrated by the step pilot.
 */
export function trickSkill(def: TrickDef): Skill {
  return {
    id: def.id,
    level: def.level,
    kind: def.kind,
    name: () => tOr(`skill.${def.id}.name`, def.name), // CREAFLY：中文名（原作顯示英文）
    description: () => tOr(`skill.${def.id}.desc`, ''),
    modes: ['demo', 'practice'],
    sides: def.sides,
    suitability: 'full',
    venue: def.venue,
    mistakes: () => def.mistakes.map((m) => {
      const name = tOr(`skill.${def.id}.mistake.${m.id}`, m.id);
      return { id: m.id, name, fails: m.fails, phase: null, hint: name };
    }),
    configure(ctx): SkillRun {
      const side = ctx.side;
      const origin = ctx.arena.start;
      const o = def.start.orbit;
      const state = o
        ? orbitStart({ ...o, dir: (o.dir * (side === 'left' ? -1 : 1)) as 1 | -1 }, add(origin, TREES[o.tree]), ctx.drone)
        : airborneAt(add(origin, vec3(0, def.start.altitude, 0)), IDENTITY, vec3((def.start.sideSpeed ?? 0) * (side === 'left' ? -1 : 1), 0, -def.start.speed));
      const config = { drone: ctx.drone, arena: ctx.arena, fc: ctx.fc, flight: ctx.flight };
      let cache: { first: FlightSample | undefined; n: number; result: SkillResult } | null = null;
      return {
        start: { state, held: true, releaseThrottle: hoverStick(ctx.fc, ctx.drone) },
        judge(samples) { // called every frame: recomputed only when the recording grows
          if (cache && cache.first === samples[0] && cache.n === samples.length) return cache.result;
          const result = judgeTrick(def, side, samples, origin);
          cache = { first: samples[0], n: samples.length, result };
          return result;
        },
        demo(mistake) {
          const key = JSON.stringify([def.id, side, mistake, ctx.fc, ctx.arena.id, ctx.flight?.id]);
          let run = demos.get(key);
          if (!run) {
            if (demos.size > 24) demos.clear();
            const steps = def.mistakes.find((m) => m.id === mistake)?.steps ?? def.steps;
            run = flyTrick(steps, side, state, origin, config);
            demos.set(key, run);
          }
          return run;
        },
      };
    },
  };
}
