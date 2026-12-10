import { attitudeDeg } from '../fc/level';
import { pilotRates, RATE_AXES } from '../fc/rates';
import { t } from '../i18n/i18n';
import { rotate, tiltDeg } from '../math/quat';
import { DEG, length, vec3, type Vec3 } from '../math/vec3';
import { atLeast, atMost, headingError, passFail } from '../drills/geometry';
import type { Check } from '../drills/types';
import type { FlightSample } from '../sim/sample';
import type { Side, SkillResult } from '../skills/types';
import { mirror } from './pilot';
import { orbitChecks } from './orbit-judge';
import type { TrickDef } from './types';

const REACHED_TOL = 15; // deg short of the goal still counts as reached
const EXIT_HOLD_MS = 500; // settled this long = the trick is over
const settled = (s: FlightSample) => tiltDeg(s.state.q) < 15 && length(s.state.omega) / DEG < 60 && Math.abs(s.state.vel.y) < 1.5;
const noseHeading = (s: FlightSample) => {
  const n = rotate(s.state.q, vec3(0, 0, -1));
  return Math.atan2(n.x, -n.z) / DEG;
};
const horizontal = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
const groupOf = (checks: Check[], group: Check['group']) => checks.map((c) => ({ ...c, group }));

/** Longest run (ms) of consecutive samples for which `test` holds. */
function longestRun(samples: readonly FlightSample[], test: (s: FlightSample) => boolean): number {
  let best = 0;
  let from: number | null = null;
  for (const s of samples) {
    if (!test(s)) from = null;
    else best = Math.max(best, s.t - (from ??= s.t));
  }
  return best;
}

/** Judges a flown trick (samples from release on): execution checks, then the exit and height checks. */
export function judgeTrick(def: TrickDef, side: Side, samples: readonly FlightSample[], origin: Vec3): SkillResult {
  const first = samples[0];
  if (!first) return { done: false, success: false, phase: null, checks: [], flags: [], insights: [], step: null };
  const g = def.goal;
  const height = (s: FlightSample) => s.state.pos.y - origin.y;
  const turned = (s: FlightSample, axis: (typeof RATE_AXES)[number]) => Math.sign(g.rotations[axis]!) * mirror(axis, side) * (s.rotation[axis] - first.rotation[axis]);
  const axes = RATE_AXES.filter((a) => g.rotations[a] !== undefined);
  // When every rotation was reached, the exit starts; it is over once settled for EXIT_HOLD_MS.
  /** When the largest one-way turn so far first reaches the goal (the same measure the check uses). */
  const reachedAt = axes.map((a) => {
    let low = 0;
    for (const s of samples) {
      const v = turned(s, a);
      low = Math.min(low, v);
      if (v - low >= Math.abs(g.rotations[a]!) - REACHED_TOL) return s.t;
    }
    return null;
  });
  const allReached = reachedAt.every((r) => r !== null) ? Math.max(first.t, ...(reachedAt as number[])) : null;
  let exit: FlightSample | null = null;
  let since: number | null = null;
  for (const s of samples) {
    if (allReached === null || s.t < allReached) continue;
    since = settled(s) ? since ?? s.t : null;
    if (since !== null && s.t - since >= EXIT_HOLD_MS) { exit = s; break; }
  }
  const crashed = samples.some((s) => s.state.crashed);
  const last = samples[samples.length - 1]!;
  const done = exit !== null || crashed || last.t - first.t >= def.timeoutMs;
  const flown = exit ? samples.filter((s) => s.t <= exit!.t) : samples;

  /** The largest one-way turn over any stretch (a flip inside an orbit, apart from the orbit's slow drift). */
  const bestRun = (a: (typeof RATE_AXES)[number]) => {
    let low = 0;
    let best = 0;
    for (const s of flown) {
      const v = turned(s, a);
      low = Math.min(low, v);
      best = Math.max(best, v - low);
    }
    return best;
  };
  const execution: Check[] = axes.map((a) => atLeast(`rot${a[0]!.toUpperCase()}${a.slice(1)}`, bestRun(a), Math.abs(g.rotations[a]!) - REACHED_TOL, '°'));
  if (g.bankHold) execution.push(atLeast('bankHold', longestRun(flown, (s) => Math.abs(attitudeDeg(s.state.q).roll) >= g.bankHold!.deg) / 1000, g.bankHold.ms / 1000, 's'));
  if (g.swings) {
    let swings = 0;
    let dir = 0;
    for (const s of flown) {
      const r = pilotRates(s.state.omega).pitch;
      if (Math.abs(r) > 60 && Math.sign(r) !== dir) { if (dir !== 0) swings++; dir = Math.sign(r); }
    }
    execution.push(atLeast('swings', swings, g.swings, ''));
  }
  if (g.stall?.ms) execution.push(atLeast('hang', longestRun(flown, (s) => length(s.state.vel) < g.stall!.maxSpeed) / 1000, g.stall.ms / 1000, 's'));
  else if (g.stall) execution.push(atMost('minSpeed', Math.min(...flown.slice(10).map((s) => horizontal(s.state.vel, vec3()))), g.stall.maxSpeed, 'm/s'));
  if (g.stopWithin) {
    const flareAt = flown.findIndex((s) => attitudeDeg(s.state.q).pitch < -15); // nose up = flaring
    const stop = flareAt < 0 ? null : flown.slice(flareAt).find((s) => horizontal(s.state.vel, vec3()) < 0.5);
    execution.push(atMost('stopDistance', flareAt >= 0 && stop ? horizontal(stop.state.pos, flown[flareAt]!.state.pos) : 99, g.stopWithin, 'm'));
  }
  if (g.orbit) execution.push(...orbitChecks(g.orbit, side, flown, origin));
  if (g.inverted) execution.push(atLeast('inverted', longestRun(flown, (s) => tiltDeg(s.state.q) >= (g.inverted!.minTilt ?? 165)) / 1000, g.inverted.ms / 1000, 's'));
  if (g.noseUpFall) execution.push(atLeast('noseUpFall', longestRun(flown, (s) => attitudeDeg(s.state.q).pitch <= -45 && s.state.vel.y < -2) / 1000, g.noseUpFall.ms / 1000, 's'));
  if (g.minDrop) execution.push(atLeast('heightDrop', height(first) - Math.min(...flown.map(height)), g.minDrop, 'm'));
  const v0 = first.state.vel;
  const n0 = Math.hypot(v0.x, v0.z) || 1;
  if (g.backSpeed !== undefined) execution.push(atLeast('backSpeed', Math.max(0, ...flown.map((s) => -(s.state.vel.x * v0.x + s.state.vel.z * v0.z) / n0)), g.backSpeed, 'm/s'));
  if (g.maxLateral !== undefined) { // distance from the entry line
    const side = (s: FlightSample) => Math.abs(((s.state.pos.x - first.state.pos.x) * -v0.z + (s.state.pos.z - first.state.pos.z) * v0.x) / n0);
    execution.push(atMost('lateral', Math.max(...flown.map(side)), g.maxLateral, 'm'));
  }
  if (g.minGain) execution.push(atLeast('heightGain', Math.max(...flown.map(height)) - height(first), g.minGain, 'm'));

  const exitChecks: Check[] = [passFail('exitStable', exit !== null)];
  if (g.exitHeading && exit) exitChecks.push(atMost('exitDir', headingError(noseHeading(exit), noseHeading(first) + (g.exitHeading === 'reversed' ? 180 : 0)), 25, '°'));
  const lowest = Math.min(...flown.map(height));
  if (g.maxLoss !== undefined) exitChecks.push(atMost('maxLoss', Math.max(0, height(first) - lowest), g.maxLoss, 'm'));
  if (g.minAltitude !== undefined) exitChecks.push(atLeast('minHeight', lowest, g.minAltitude, 'm'));
  if (g.maxHeight !== undefined) execution.push(atMost('maxHeight', Math.max(...flown.map(height)), g.maxHeight, 'm'));
  if (g.maxDrift !== undefined) exitChecks.push(atMost('drift', Math.max(...flown.map((s) => horizontal(s.state.pos, first.state.pos))), g.maxDrift, 'm'));

  const checks = [...groupOf(execution, 'execution'), ...groupOf(exitChecks, 'exit')];
  return {
    done, success: done && !crashed && checks.every((c) => c.ok), phase: null, checks, flags: crashed ? ['crashed'] : [], insights: [],
    step: done ? null : t(allReached === null ? 'trick.step.execute' : 'trick.step.settle'),
  };
}
