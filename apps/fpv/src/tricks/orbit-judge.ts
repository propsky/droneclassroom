import { atLeast } from '../drills/geometry';
import type { Check } from '../drills/types';
import { rotate, tiltDeg } from '../math/quat';
import { add, DEG, vec3, type Vec3 } from '../math/vec3';
import type { FlightSample } from '../sim/sample';
import type { Side } from '../skills/types';
import { sweptDeg, TREES, type Tree } from './orbit';

/** What an orbit must show: laps round the tree, mostly facing out, tilted and on the circle. */
export interface OrbitGoal {
  tree: Tree;
  radius: number;
  tol: number; // m off the radius still counts as on the circle
  laps: number; // each way, with bothWays
  minTilt: number; // deg from vertical
  facingDeg: number; // nose within this of facing straight out
  share: number; // of the orbit's time, 0–1, for facing, tilt and radius
  bothWays?: boolean; // a direction change: laps one way, then laps back
}

const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);

export function orbitChecks(g: OrbitGoal, _side: Side, flown: readonly FlightSample[], origin: Vec3): Check[] {
  const center = add(origin, TREES[g.tree]);
  let run = 0;
  let max = 0;
  let back = 0; // furthest come back after the furthest one way
  let end = flown.length; // samples until the laps are done
  const needed = g.laps * 360;
  for (let i = 1; i < flown.length; i++) {
    run += sweptDeg(center, flown[i - 1]!.state.pos, flown[i]!.state.pos);
    max = Math.max(max, Math.abs(run));
    back = Math.max(back, max - Math.abs(run));
    if (end === flown.length && (g.bothWays ? max >= needed && back >= needed : Math.abs(run) >= needed)) end = i + 1;
  }
  const orbit = flown.slice(0, end);
  const facing = orbit.filter((s) => {
    const n = rotate(s.state.q, vec3(0, 0, -1));
    const out = Math.atan2(s.state.pos.z - center.z, s.state.pos.x - center.x);
    const nose = Math.atan2(n.z, n.x);
    const off = Math.abs(((nose - out) / DEG + 540) % 360 - 180);
    return Math.hypot(n.x, n.z) > 0.05 && off <= g.facingDeg;
  }).length;
  const tilted = orbit.filter((s) => tiltDeg(s.state.q) >= g.minTilt).length;
  const onCircle = orbit.filter((s) => Math.abs(Math.hypot(s.state.pos.x - center.x, s.state.pos.z - center.z) - g.radius) <= g.tol).length;
  const need = Math.round(g.share * 100);
  const checks = [
    atLeast('laps', Math.floor(max / 360), g.laps, `/${g.laps}`, `${g.laps}/${g.laps}`),
    ...(g.bothWays ? [atLeast('lapsBack', Math.floor(back / 360), g.laps, `/${g.laps}`, `${g.laps}/${g.laps}`)] : []),
    atLeast('facingOut', pct(facing, orbit.length), need, '%'),
    atLeast('tiltShare', pct(tilted, orbit.length), need, '%'),
    atLeast('radiusShare', pct(onCircle, orbit.length), need, '%'),
  ];
  return checks;
}
