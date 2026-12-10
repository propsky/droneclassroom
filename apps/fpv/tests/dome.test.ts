import { describe, expect, it } from 'vitest';
import { computeMetrics, DEFAULT_RECOVERY } from '../src/analysis/metrics';
import type { ControlFrame } from '../src/input/types';
import { fromAxisAngle } from '../src/math/quat';
import { DEG, vec3 } from '../src/math/vec3';
import { ARENAS, ceilingAt, DOME, domeRoof } from '../src/physics/arena';
import { airborneAt } from '../src/physics/state';
import { FlightSim } from '../src/sim/flight-sim';
import { InputTimeline } from '../src/sim/input-timeline';
import type { FlightSample } from '../src/sim/sample';
import { CONFIG } from './helpers';

const dome = ARENAS.dome;

function fly(start: ReturnType<typeof airborneAt>, sticks: Partial<ControlFrame>, ms: number): FlightSample[] {
  const tl = new InputTimeline([{ t: 0, roll: 0, pitch: 0, yaw: 0, throttle: 0.6, arm: true, mode: 'acro', ...sticks }]);
  const sim = new FlightSim({ ...CONFIG, arena: dome });
  sim.reset(sim.settings, start);
  const out: FlightSample[] = [];
  for (let t = 20; t <= ms; t += 20) {
    sim.advanceTo(t, tl);
    out.push(sim.latest);
  }
  return out;
}

describe('dome stadium', () => {
  it('has a curved roof: 65 m at the centre, lower toward the stands, 25 m at the outer wall', () => {
    expect(domeRoof(DOME, 0)).toBeCloseTo(65);
    expect(domeRoof(DOME, DOME.outerRadius)).toBeCloseTo(25);
    expect(ceilingAt(dome, 50, 0)).toBeLessThan(65);
    expect(ceilingAt(dome, 0, DOME.flyRadius)).toBeGreaterThan(40);
  });

  it('a climb stops at the roof height of that spot', () => {
    const hit = (ss: ReturnType<typeof fly>) => ss.find((x) => x.state.crashed)!; // 撞到那一刻（之後殘骸會掉下去）
    const centre = hit(fly(airborneAt(vec3(0, 50, 0)), { throttle: 1 }, 4000));
    expect(centre.state.pos.y).toBeCloseTo(65 - 0.11, 1);
    expect(centre.state.crashReason).toMatch(/天花板/);
    const edge = hit(fly(airborneAt(vec3(70, 30, 0)), { throttle: 1 }, 4000));
    expect(edge.state.pos.y).toBeCloseTo(domeRoof(DOME, Math.hypot(edge.state.pos.x, edge.state.pos.z)) - 0.11, 1);
  });

  it('the round stand wall stops the craft at the fly radius', () => {
    const tilted = airborneAt(vec3(60, 10, 0), fromAxisAngle(vec3(0, 0, 1), -30 * DEG)); // rolled right → drifts +X
    const end = fly(tilted, { throttle: 0.5 }, 6000).at(-1)!;
    expect(Math.hypot(end.state.pos.x, end.state.pos.z)).toBeLessThanOrEqual(DOME.flyRadius - 0.11 + 1e-6);
    expect(end.state.crashReason).toMatch(/看台/);
  });

  it('ceiling clearance follows the curved roof, not just the highest point', () => {
    const near = fly(airborneAt(vec3(70, 30, 0)), { throttle: 0.33 }, 500);
    const m = computeMetrics(near, { startRateDps: 100, doneDeg: 350, radius: 0.11, ceilingAt: (x, z) => ceilingAt(dome, x, z), recovery: DEFAULT_RECOVERY });
    expect(m.ceilingClearance).toBeCloseTo(domeRoof(DOME, 70) - m.maxAlt - 0.11, 0);
    expect(m.ceilingClearance).toBeLessThan(65 - m.maxAlt - 1);
  });
});
