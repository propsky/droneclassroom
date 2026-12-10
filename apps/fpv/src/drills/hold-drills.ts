import { t } from '../i18n/i18n';
import { vec3 } from '../math/vec3';
import { atLeast, atMost, elapsed, finished, groundDistance, maxOf, running } from './geometry';
import type { DrillDef, Point } from './types';

// All thresholds are [GUESS] (spec 第一級: tune after real flights).
const SPOT = vec3(0, 0, -6); // hover/altitude target, 6 m ahead of the pad
const HOVER = { height: 3, ms: 10_000, drift: 1, band: 0.5 };
const LEVELS = { start: 3, targets: [6, 9, 3], tolerance: 0.5, holdMs: 2000, overshoot: 0.5 };
const LANDING = { start: vec3(0, 4, -8), miss: 0.5, sinkSpeed: 1, tilt: 10 };
const crashed = (track: readonly Point[]) => track.some((p) => p.crashed);

export const HOVER_DRILL: DrillDef = {
  id: 'hover',
  sides: null,
  timeoutMs: HOVER.ms,
  start: () => ({ pos: vec3(SPOT.x, HOVER.height, SPOT.z), headingDeg: 0 }),
  marks: () => [
    { kind: 'disc', at: SPOT, radius: HOVER.drift },
    { kind: 'band', at: SPOT, radius: HOVER.drift, low: HOVER.height - HOVER.band, high: HOVER.height + HOVER.band },
  ],
  evaluate(track) {
    const window = track.filter((p) => p.t - track[0]!.t <= HOVER.ms);
    const checks = [
      atMost('drift', maxOf(window.map((p) => groundDistance(p.pos, SPOT))), HOVER.drift, 'm'),
      atMost('height', maxOf(window.map((p) => Math.abs(p.pos.y - HOVER.height))), HOVER.band, 'm', `±${HOVER.band} m`),
    ];
    if (elapsed(track) >= HOVER.ms || crashed(track)) return finished(checks, crashed(track));
    return running(checks, t('drill.step.hold', { s: ((HOVER.ms - elapsed(track)) / 1000).toFixed(0) }));
  },
};

export const ALTITUDE_DRILL: DrillDef = {
  id: 'altitude',
  sides: null,
  timeoutMs: 45_000,
  start: () => ({ pos: vec3(SPOT.x, LEVELS.start, SPOT.z), headingDeg: 0 }),
  marks: () => [
    { kind: 'disc', at: SPOT, radius: 1.5 },
    ...[3, 6, 9].map((h) => ({ kind: 'band' as const, at: SPOT, radius: 1.5, low: h - LEVELS.tolerance, high: h + LEVELS.tolerance })),
  ],
  evaluate(track) {
    let level = 0;
    let holdFrom: number | null = null;
    let overshoot = 0;
    let from = LEVELS.start;
    for (const p of track) {
      const target = LEVELS.targets[level];
      if (target === undefined) break;
      const dir = Math.sign(target - from);
      overshoot = Math.max(overshoot, dir * (p.pos.y - target)); // beyond the target in the direction of travel
      if (Math.abs(p.pos.y - target) > LEVELS.tolerance) holdFrom = null;
      else if (holdFrom === null) holdFrom = p.t;
      else if (p.t - holdFrom >= LEVELS.holdMs) {
        level++;
        from = target;
        holdFrom = null;
      }
    }
    const n = LEVELS.targets.length;
    const checks = [
      atLeast('levels', level, n, `/${n}`, `${n}/${n}`),
      atMost('overshoot', overshoot, LEVELS.overshoot, 'm'),
    ];
    if (level >= n || elapsed(track) >= 45_000 || crashed(track)) return finished(checks, crashed(track));
    return running(checks, t('drill.step.goTo', { h: LEVELS.targets[level]! }));
  },
};

export const LANDING_DRILL: DrillDef = {
  id: 'landing',
  sides: null,
  timeoutMs: 30_000,
  start: () => ({ pos: LANDING.start, headingDeg: 180 }), // facing back to the pad
  marks: () => [{ kind: 'disc', at: vec3(), radius: LANDING.miss }],
  evaluate(track) {
    const i = track.findIndex((p) => p.landed);
    const touch = track[i];
    const before = track[Math.max(0, i - 1)];
    const checks = touch && before ? [
      atMost('miss', groundDistance(touch.pos, vec3()), LANDING.miss, 'm'),
      atMost('sink', Math.max(0, -before.vel.y), LANDING.sinkSpeed, 'm/s'),
      atMost('tilt', before.tiltDeg, LANDING.tilt, '°'),
    ] : [];
    if (touch || crashed(track) || elapsed(track) >= 30_000) return finished(checks.length ? checks : [atLeast('landed', 0, 1, '', '✓')], crashed(track));
    return running(checks, t('drill.step.land'));
  },
};
