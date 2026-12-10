import { ALTITUDE_DRILL, HOVER_DRILL, LANDING_DRILL } from './hold-drills';
import { LINE_DRILL, REVERSE_DRILL, SIDEWAYS_DRILL, SPEED_DRILL } from './line-drills';
import { CIRCLE_DRILL, TURNS_DRILL } from './loop-drills';
import type { DrillDef, DrillId, DrillSide } from './types';

/** The nine Level 1 drills, in the suggested order (spec 第一級：基本功). */
export const DRILLS: readonly DrillDef[] = [
  HOVER_DRILL, ALTITUDE_DRILL, LINE_DRILL, SPEED_DRILL, SIDEWAYS_DRILL, REVERSE_DRILL, TURNS_DRILL, CIRCLE_DRILL, LANDING_DRILL,
];

export const drillById = (id: string | null): DrillDef | null => DRILLS.find((d) => d.id === id) ?? null;

/** The side to fly: the requested one if the drill has it, else its first (or 'right' when it has none). */
export const sideFor = (d: DrillDef, wanted: string | null): DrillSide =>
  d.sides?.find((s) => s === wanted) ?? d.sides?.[0] ?? 'right';

export type { DrillDef, DrillId, DrillSide };
