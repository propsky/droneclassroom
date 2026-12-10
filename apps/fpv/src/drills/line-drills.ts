import { t } from '../i18n/i18n';
import { vec3 } from '../math/vec3';
import { atLeast, atMost, elapsed, finished, headingError, horizontal, maxOf, running } from './geometry';
import type { Check, DrillDef, DrillResult, DrillSide, Mark, Point } from './types';

// All thresholds are [GUESS]. The track runs forward (−z) from a start line 5 m ahead of the pad.
const HEIGHT = 3;
const START_Z = -5;
const STOP_SPEED = 0.3; // m/s: counts as stopped
const crashed = (track: readonly Point[]) => track.some((p) => p.crashed);
const groundLine = (z: number, half = 3): Mark => ({ kind: 'line', from: vec3(-half, 0, z), to: vec3(half, 0, z) });
const trackMarks = (...stops: number[]): Mark[] => [
  { kind: 'line', from: vec3(0, 0, START_Z), to: vec3(0, 0, Math.min(...stops)) },
  groundLine(START_Z), ...stops.map((z) => groundLine(z)),
];
const past = (p: Point, z: number) => p.pos.z <= z;

/** Points from the start line on, and where it first stopped `minRun` metres or more past it. */
function run(track: readonly Point[], minRun: number) {
  const from = track.findIndex((p) => past(p, START_Z));
  const seg = from < 0 ? [] : track.slice(from);
  const stopAt = seg.findIndex((p) => START_Z - p.pos.z >= minRun && horizontal(p.vel) < STOP_SPEED);
  return { seg: stopAt < 0 ? seg : seg.slice(0, stopAt + 1), stop: stopAt < 0 ? null : seg[stopAt]! };
}

const heightCheck = (seg: readonly Point[], band: number): Check =>
  atMost('height', maxOf(seg.map((p) => Math.abs(p.pos.y - HEIGHT))), band, 'm', `±${band} m`);
const lateralCheck = (seg: readonly Point[], limit: number): Check => atMost('lateral', maxOf(seg.map((p) => Math.abs(p.pos.x))), limit, 'm');

/** Ends at the stop (or timeout/crash); the stop must be within `tol` of `stopZ`. */
function stopResult(track: readonly Point[], checks: Check[], stop: Point | null, stopZ: number, tol: number, timeoutMs: number): DrillResult {
  const last = track[track.length - 1];
  const at = stop ?? last;
  const all = [...checks, atMost('stop', at ? Math.abs(at.pos.z - stopZ) : 99, tol, 'm', `±${tol} m`)];
  if (stop || crashed(track) || elapsed(track) >= timeoutMs) return finished(all, crashed(track));
  return running(checks, t(track.some((p) => past(p, START_Z)) ? 'drill.step.stopAt' : 'drill.step.toStart'));
}

export const LINE_DRILL: DrillDef = {
  id: 'line',
  sides: null,
  timeoutMs: 40_000,
  start: () => ({ pos: vec3(0, HEIGHT, 0), headingDeg: 0 }),
  marks: () => trackMarks(-35),
  evaluate(track) {
    const { seg, stop } = run(track, 10);
    return stopResult(track, [heightCheck(seg, 1), lateralCheck(seg, 1)], stop, -35, 1.5, 40_000);
  },
};

export const SPEED_DRILL: DrillDef = {
  id: 'speed',
  sides: null,
  timeoutMs: 45_000,
  start: () => ({ pos: vec3(0, HEIGHT, 0), headingDeg: 0 }),
  marks: () => trackMarks(-25, -45, -65),
  evaluate(track) {
    const { seg, stop } = run(track, 40); // accelerate to −25, coast to −45, stop at −65
    const at25 = seg.find((p) => past(p, -25));
    const coast = seg.filter((p) => past(p, -25) && !past(p, -45)).map((p) => horizontal(p.vel));
    const checks = [
      atLeast('entrySpeed', at25 ? horizontal(at25.vel) : 0, 6, 'm/s'),
      atLeast('coastMin', coast.length ? Math.min(...coast) : 0, 6, 'm/s'),
      atMost('coastMax', maxOf(coast), 10, 'm/s', '≤ 10 m/s'),
      heightCheck(seg, 1.5),
    ];
    return stopResult(track, checks, stop, -65, 2, 45_000);
  },
};

/** Sideways and reverse: the same 30 m line flown with the nose turned away from the travel direction. */
function turnedLine(id: 'sideways' | 'reverse', heading: (side: DrillSide) => number, maxSpeed: number | null): DrillDef {
  const END_Z = -35;
  return {
    id,
    sides: id === 'sideways' ? ['left', 'right'] : null,
    timeoutMs: 40_000,
    start: (side) => ({ pos: vec3(0, HEIGHT, 0), headingDeg: heading(side) }),
    marks: () => trackMarks(END_Z),
    evaluate(track, side) {
      const from = track.findIndex((p) => past(p, START_Z));
      const end = track.findIndex((p) => past(p, END_Z));
      const seg = from < 0 ? [] : track.slice(from, end < 0 ? undefined : end + 1);
      const checks = [
        heightCheck(seg, 1),
        lateralCheck(seg, 1.5),
        atMost('heading', maxOf(seg.map((p) => headingError(p.headingDeg, heading(side)))), 20, '°'),
        ...(maxSpeed === null ? [] : [atMost('maxSpeed', maxOf(seg.map((p) => horizontal(p.vel))), maxSpeed, 'm/s')]),
      ];
      const done = end >= 0 || crashed(track) || elapsed(track) >= 40_000;
      if (!done) return running(checks, t(from < 0 ? 'drill.step.toStart' : 'drill.step.toEnd'));
      return finished([...checks, atLeast('reached', end >= 0 ? 1 : 0, 1, '', '✓')], crashed(track));
    },
  };
}

export const SIDEWAYS_DRILL = turnedLine('sideways', (side) => (side === 'left' ? -90 : 90), null);
export const REVERSE_DRILL = turnedLine('reverse', () => 180, 5);
