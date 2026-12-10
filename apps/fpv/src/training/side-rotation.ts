import type { FlightMode } from '../fc/level';
import type { Attempt } from './attempt-types';
import { progressKeyOf, type Progress, type SkillProgress } from './progress';

/**
 * Practising both directions of a skill with sides (left/right turns, rolls, orbits…): a skill counts
 * as passed only when every side has passed, the weaker side is pointed out, and practice can switch
 * sides by itself between attempts.
 */
export type SideRotation = 'fixed' | 'alternate' | 'weak';
export const SIDE_ROTATIONS: readonly SideRotation[] = ['fixed', 'alternate', 'weak'];
const WEAK_RUN = 2; // 'weak': two attempts on the weak side, then one on the other

/** Share of the last five attempts that succeeded; 0 when never practised (untried is weakest). */
export function sideRate(p: SkillProgress | null): number {
  const last = p?.recent.slice(-5) ?? [];
  return last.length ? last.filter(Boolean).length / last.length : 0;
}

export interface SidesStatus {
  passed: boolean; // every side passed
  weak: string | null; // the side with the clearly lowest recent success, if any
  each: { side: string; progress: SkillProgress | null }[];
}

export function sidesStatus(progress: Pick<Progress, 'get'>, skillId: string, sides: readonly string[], mode: FlightMode): SidesStatus {
  const each = sides.map((side) => ({ side, progress: progress.get(progressKeyOf(skillId, side, mode)) }));
  return { passed: each.every((e) => e.progress?.passed), weak: weakest(each.map((e) => ({ side: e.side, rate: sideRate(e.progress) }))), each };
}

/** The single side with the lowest rate, or null when several share it. */
function weakest(rates: readonly { side: string; rate: number }[]): string | null {
  const low = Math.min(...rates.map((r) => r.rate));
  const at = rates.filter((r) => r.rate === low);
  return at.length === 1 ? at[0]!.side : null;
}

/**
 * The side for the next attempt. `streak` = attempts just flown in a row on `current`.
 * alternate: the next side in turn; weak: the weak side twice, then the next one once.
 */
export function nextSide(sides: readonly string[], current: string, rotation: SideRotation, streak: number, rate: (side: string) => number): string {
  const after = (s: string) => sides[(sides.indexOf(s) + 1) % sides.length]!;
  if (rotation === 'fixed' || sides.length < 2) return current;
  if (rotation === 'alternate') return after(current);
  const weak = weakest(sides.map((side) => ({ side, rate: rate(side) })));
  if (weak === null) return after(current);
  if (current !== weak) return weak;
  return streak >= WEAK_RUN ? after(weak) : weak;
}

/**
 * After a finished practice attempt of `skill` on `side` (the last one in `attempts`), the side for
 * the next attempt; null when the last attempt does not count (no sides, not practice, unfinished).
 */
export function sideAfter(
  attempts: readonly Attempt[], skill: { id: string; sides: readonly string[] | null }, side: string, rotation: SideRotation, rate: (side: string) => number,
): string | null {
  const last = attempts[attempts.length - 1];
  const ours = (a: Attempt) => a.mode === 'practice' && a.skill?.id === skill.id && a.skill.side === side;
  if (!skill.sides || !last || !ours(last) || !last.result?.done) return null;
  let streak = 0;
  for (let i = attempts.length - 1; i >= 0 && ours(attempts[i]!); i--) streak++;
  return nextSide(skill.sides, side, rotation, streak, rate);
}

