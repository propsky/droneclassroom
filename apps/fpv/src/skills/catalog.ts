import { BACKFLIP } from '../maneuvers/backflip';
import { DOUBLE_BACKFLIP, DOUBLE_ROLL, FRONTFLIP, HALF_YAW, ROLL, YAW_SPIN } from '../maneuvers/rotation-tricks';
import { drillById } from '../drills/drills';
import { DRILL_MISTAKES } from '../drills/drill-demo';
import { drillSkill } from './drill-skill';
import { ORBIT_DRILL } from '../drills/loop-drills';
import { maneuverSkill } from './maneuver-skill';
import { trickSkill } from './trick-skill';
import { TRICKS } from '../tricks/defs';
import { ADVANCED_TRICKS } from '../tricks/defs-advanced';
import type { TrickDef } from '../tricks/types';
import type { Level, Side, Skill, SkillKind } from './types';

/**
 * Skill catalogue in five levels (after the FPV Freestyle Training Matrix; not an official
 * grading): the skill registry. An entry with a `skill` can be flown; the others are planned and shown greyed out.
 * Nothing is locked: the order within a level is only a suggestion.
 */
export const LEVELS: readonly Level[] = [1, 2, 3, 4, 5];
export type { Level, SkillKind };

export interface SkillEntry {
  id: string;
  level: Level;
  kind: SkillKind;
  name: string; // FPV name; Level 1 drills are translated under skill.<id>.name
  /** The flyable implementation of the skill contract; null = planned. */
  skill: Skill | null;
  /** Planned drills: translated description, success line and mistake versions (skill.<id>.*). */
  planned?: { mistakes: readonly string[] };
  sides?: boolean; // left and right are counted separately
  needsReference?: boolean; // community-defined: needs a reference video before it is built
}

const drill = (id: string, name: string, sides = false): SkillEntry =>
  ({ id, level: 1, kind: 'path', name, skill: drillSkill(drillById(id)!), planned: { mistakes: DRILL_MISTAKES[id] ?? [] }, sides });
const trick = (level: Level, kind: SkillKind, name: string, needsReference = false): SkillEntry =>
  ({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), level, kind, name, skill: null, needsReference });

const ALL_TRICKS = [...TRICKS, ...ADVANCED_TRICKS];
const trickById = (id: string): TrickDef => ALL_TRICKS.find((x) => x.id === id)!;
const built = (d: TrickDef): SkillEntry => ({ id: d.id, level: d.level, kind: d.kind, name: d.name, skill: trickSkill(d), sides: !!d.sides });

export const SKILLS: readonly SkillEntry[] = [
  drill('hover', 'Hover hold'),
  drill('altitude', 'Altitude control'),
  drill('line', 'Straight line and stop'),
  drill('speed', 'Speed control'),
  drill('sideways', 'Sideways flight', true),
  drill('reverse', 'Reverse flight'),
  drill('turns', '90° / 180° turns', true),
  drill('circle', 'Circles and figure 8', true),
  drill('landing', 'Landing'),

  built(trickById('half-roll')),
  { id: ROLL.id, level: 2, kind: 'rotation', name: ROLL.name, skill: maneuverSkill(ROLL, 2, 'rotation'), sides: true },
  { id: DOUBLE_ROLL.id, level: 2, kind: 'rotation', name: DOUBLE_ROLL.name, skill: maneuverSkill(DOUBLE_ROLL, 2, 'rotation'), sides: true },
  { id: BACKFLIP.id, level: 2, kind: 'rotation', name: BACKFLIP.name, skill: maneuverSkill(BACKFLIP, 2, 'rotation') },
  { id: FRONTFLIP.id, level: 2, kind: 'rotation', name: FRONTFLIP.name, skill: maneuverSkill(FRONTFLIP, 2, 'rotation') },
  { id: DOUBLE_BACKFLIP.id, level: 2, kind: 'rotation', name: DOUBLE_BACKFLIP.name, skill: maneuverSkill(DOUBLE_BACKFLIP, 2, 'rotation') },
  { id: HALF_YAW.id, level: 2, kind: 'rotation', name: HALF_YAW.name, skill: maneuverSkill(HALF_YAW, 2, 'rotation'), sides: true },
  { id: YAW_SPIN.id, level: 2, kind: 'rotation', name: YAW_SPIN.name, skill: maneuverSkill(YAW_SPIN, 2, 'rotation'), sides: true },
  built(trickById('barrel-roll')),
  built(trickById('dive')),
  built(trickById('reverse-dive')),
  built(trickById('stall')),
  built(trickById('flare')),
  built(trickById('tornado-dive')),
  built(trickById('look-back')),
  built(trickById('flippy-floppy')),
  built(trickById('cali-slide')),

  built(trickById('split-s')),
  built(trickById('reverse-split-s')),
  built(trickById('immelmann')),
  built(trickById('power-loop')),
  { id: 'orbit', level: 3, kind: 'path', name: 'Orbit', skill: drillSkill(ORBIT_DRILL, 3), planned: { mistakes: DRILL_MISTAKES.orbit ?? [] }, sides: true },
  built(trickById('knife-edge')),
  built(trickById('butter-knife')),
  built(trickById('tic-toc')),
  built(trickById('rewind')),
  built(trickById('throw-back')),
  built(trickById('reverse-power-loop')),
  built(trickById('sideways-power-loop')),
  built(trickById('corkscrew')),
  built(trickById('wacky-roll')),
  built(trickById('sideways-rewind')),
  built(trickById('shove-it')),

  built(trickById('inverted-yaw-spin')),
  built(trickById('juicy-flick')),
  built(trickById('matty-flip')),
  built(trickById('double-flip-matty')),
  built(trickById('roll-matty')),
  built(trickById('rodeo-flip')),
  built(trickById('hurricane-flip')),
  built(trickById('makita-flip')),
  built(trickById('laser-flip')),
  built(trickById('vanny-roll')),
  built(trickById('sick-flip')),
  built(trickById('knife-edge-roll')),
  built(trickById('tidwell-flip')),
  built(trickById('knife-edge-back-flip')),
  trick(4, 'mixed', 'Coin Toss', true),

  built(trickById('trippy-spin')),
  built(trickById('trippy-spin-direction-change')),
  built(trickById('trippy-spin-front-flip')),
  built(trickById('trippy-spin-back-flip')),
  built(trickById('rubik-s-cube')),
  built(trickById('inverted-yaw-spin-tic-toc')),
  built(trickById('double-flip-inverted-yaw-spin')),
  trick(5, 'mixed', 'Power Loop → Roll → Dive'),
  trick(5, 'mixed', 'Weak-side flow'),
];

export const skillsOf = (level: Level): readonly SkillEntry[] => SKILLS.filter((s) => s.level === level);

/** Every flyable skill, in level and suggested order. */
export const FLYABLE: readonly Skill[] = SKILLS.flatMap((s) => (s.skill ? [s.skill] : []));

/** A flyable skill by id (also accepts the old ?maneuver= / ?drill= ids, which are the same). */
export const skillById = (id: string | null | undefined): Skill | null => FLYABLE.find((s) => s.id === id) ?? null;

/** The side to fly: the wanted one if the skill has it, else its first (or 'right' when it has none). */
export const sideOf = (skill: Skill, wanted: string | null | undefined): Side => skill.sides?.find((s) => s === wanted) ?? skill.sides?.[0] ?? 'right';
