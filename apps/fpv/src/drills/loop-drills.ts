import { t } from '../i18n/i18n';
import { dot, sub, vec3, type Vec3 } from '../math/vec3';
import { atLeast, atMost, elapsed, finished, groundDistance, headingError, headingVector, maxOf, running, sweptAngle } from './geometry';
import type { DrillDef, DrillSide, Mark, Point } from './types';

// All thresholds are [GUESS].
const HEIGHT = 3;
const crashed = (track: readonly Point[]) => track.some((p) => p.crashed);
const sign = (side: DrillSide) => (side === 'left' ? -1 : 1);

// ── Square circuit: 20 m sides, a gate in the middle of each side, turning left or right at the corners.
const GATE = { width: 4, low: 1.5, high: 4.5, heading: 15 };
const gates = (side: DrillSide) => {
  const s = sign(side);
  return [
    { at: vec3(0, 0, -15), dirDeg: 0 },
    { at: vec3(10 * s, 0, -25), dirDeg: 90 * s },
    { at: vec3(20 * s, 0, -15), dirDeg: 180 },
    { at: vec3(10 * s, 0, -5), dirDeg: -90 * s },
  ];
};

export const TURNS_DRILL: DrillDef = {
  id: 'turns',
  sides: ['left', 'right'],
  timeoutMs: 60_000,
  start: () => ({ pos: vec3(0, HEIGHT, 0), headingDeg: 0 }),
  marks(side) {
    const s = sign(side);
    const corners = [vec3(0, 0, -5), vec3(0, 0, -25), vec3(20 * s, 0, -25), vec3(20 * s, 0, -5)];
    return [
      ...corners.map((from, i): Mark => ({ kind: 'line', from, to: corners[(i + 1) % 4]! })),
      ...gates(side).map((g): Mark => ({ kind: 'gate', ...g, width: GATE.width, low: GATE.low, high: GATE.high })),
    ];
  },
  evaluate(track, side) {
    const list = gates(side);
    let next = 0;
    let passed = 0;
    const headingErrors: number[] = [];
    for (let i = 1; i < track.length && next < list.length; i++) {
      const g = list[next]!;
      const dir = headingVector(g.dirDeg);
      const along = (p: Point) => dot(sub(p.pos, g.at), dir);
      if (along(track[i - 1]!) >= 0 || along(track[i]!) < 0) continue; // not crossing this gate's plane
      const p = track[i]!;
      const lateral = Math.abs(dot(sub(p.pos, g.at), vec3(-dir.z, 0, dir.x)));
      if (lateral <= GATE.width / 2 && p.pos.y >= GATE.low && p.pos.y <= GATE.high) passed++;
      headingErrors.push(headingError(Math.atan2(p.vel.x, -p.vel.z) * (180 / Math.PI), g.dirDeg));
      next++;
    }
    const checks = [atLeast('gates', passed, list.length, `/${list.length}`, `${list.length}/${list.length}`), atMost('exitHeading', maxOf(headingErrors), GATE.heading, '°')];
    if (next >= list.length || crashed(track) || elapsed(track) >= 60_000) return finished(checks, crashed(track));
    return running(checks, t('drill.step.gate', { n: next + 1 }));
  },
};

// ── Circle around the grey tree (15 m), or a figure 8 around the grey and blue trees (grass field).
const R = 15;
const GREY = vec3(-15, 0, -45); // pad-local: the pad is 15 m right of and 45 m behind the grey tree
const BLUE = vec3(-15, 0, -75);
const CROSS = vec3(-15, 0, -60);
const CIRCLE = { radius: 2, height: 1, cross: 2 };

const radiusError = (pts: readonly Point[], c: Vec3) => maxOf(pts.map((p) => Math.abs(groundDistance(p.pos, c) - R)));

/** Index where the swept angle around `c` first reaches a full turn, or −1. */
function lapEnd(track: readonly Point[], c: Vec3): number {
  let total = 0;
  for (let i = 1; i < track.length; i++) {
    total += sweptAngle([track[i - 1]!, track[i]!], c); // one step at a time: linear, not quadratic
    if (Math.abs(total) >= 360) return i;
  }
  return -1;
}

export const CIRCLE_DRILL: DrillDef = {
  id: 'circle',
  sides: ['left', 'right', 'eight'],
  timeoutMs: 90_000,
  start: (side) => side === 'eight'
    ? { pos: vec3(CROSS.x, HEIGHT, CROSS.z), headingDeg: 90 } // right turn around grey, then left around blue
    : { pos: vec3(GREY.x + R, HEIGHT, GREY.z), headingDeg: side === 'left' ? 0 : 180 },
  marks: (side) => side === 'eight'
    ? [{ kind: 'ring', center: GREY, radius: R, height: HEIGHT }, { kind: 'ring', center: BLUE, radius: R, height: HEIGHT }, { kind: 'disc', at: CROSS, radius: CIRCLE.cross }]
    : [{ kind: 'ring', center: GREY, radius: R, height: HEIGHT }],
  evaluate(track, side) {
    const first = lapEnd(track, GREY);
    const loops = side === 'eight' ? [track.slice(0, first < 0 ? undefined : first + 1), first < 0 ? [] : track.slice(first)] : [track];
    const second = side === 'eight' && first >= 0 ? lapEnd(loops[1]!, BLUE) : -1;
    const laps = side === 'eight' ? (first >= 0 ? 1 : 0) + (second >= 0 ? 1 : 0) : first >= 0 ? 1 : 0;
    const need = side === 'eight' ? 2 : 1;
    const flown = side === 'eight' ? [...loops[0]!, ...(second >= 0 ? loops[1]!.slice(0, second + 1) : loops[1]!)] : track.slice(0, first < 0 ? undefined : first + 1);
    const checks = [
      atLeast('laps', laps, need, `/${need}`, `${need}/${need}`),
      atMost('radius', side === 'eight' ? Math.max(radiusError(loops[0]!, GREY), radiusError(loops[1]!, BLUE)) : radiusError(flown, GREY), CIRCLE.radius, 'm', `±${CIRCLE.radius} m`),
      atMost('height', maxOf(flown.map((p) => Math.abs(p.pos.y - HEIGHT))), CIRCLE.height, 'm', `±${CIRCLE.height} m`),
    ];
    if (side === 'eight') {
      const crossings = [first, first >= 0 && second >= 0 ? first + second : -1].filter((i) => i >= 0).map((i) => groundDistance(track[i]!.pos, CROSS));
      checks.push(atMost('crossing', maxOf(crossings), CIRCLE.cross, 'm'));
    }
    if (laps >= need || crashed(track) || elapsed(track) >= 90_000) return finished(checks, crashed(track));
    return running(checks, t(side === 'eight' && first >= 0 ? 'drill.step.loopBlue' : 'drill.step.loopGrey'));
  },
};

// ── Orbit (Level 3): two laps around the grey tree at 8 m with the nose on the tree. Radius and laps are [GUESS].
// (Trippy Spin, nose out and tilted, is a trick: tricks/orbit.ts.)
const ORBIT = { radius: 8, tolerance: 2, height: 1, facing: 30, laps: 2 };
/** Heading that looks at the tree from `pos`. */
export const towardTree = (pos: Vec3) => Math.atan2(GREY.x - pos.x, -(GREY.z - pos.z)) * (180 / Math.PI);

export const ORBIT_DRILL: DrillDef = {
  id: 'orbit',
  sides: ['left', 'right'],
  timeoutMs: 90_000,
  start: () => ({ pos: vec3(GREY.x + ORBIT.radius, HEIGHT, GREY.z), headingDeg: -90 }), // east of the tree, looking at it
  marks: () => [{ kind: 'ring', center: GREY, radius: ORBIT.radius, height: HEIGHT }],
  evaluate(track) {
    let total = 0;
    let end = -1;
    for (let i = 1; i < track.length && end < 0; i++) {
      total += sweptAngle([track[i - 1]!, track[i]!], GREY);
      if (Math.abs(total) >= 360 * ORBIT.laps) end = i;
    }
    const flown = end < 0 ? track : track.slice(0, end + 1);
    const checks = [
      atLeast('laps', Math.floor(Math.abs(total) / 360), ORBIT.laps, `/${ORBIT.laps}`, `${ORBIT.laps}/${ORBIT.laps}`),
      atMost('radius', maxOf(flown.map((p) => Math.abs(groundDistance(p.pos, GREY) - ORBIT.radius))), ORBIT.tolerance, 'm', `±${ORBIT.tolerance} m`),
      atMost('height', maxOf(flown.map((p) => Math.abs(p.pos.y - HEIGHT))), ORBIT.height, 'm', `±${ORBIT.height} m`),
      atMost('noseToCenter', maxOf(flown.map((p) => headingError(p.headingDeg, towardTree(p.pos)))), ORBIT.facing, '°'),
    ];
    if (end >= 0 || crashed(track) || elapsed(track) >= 90_000) return finished(checks, crashed(track));
    return running(checks, t('drill.step.loopGrey'));
  },
};
