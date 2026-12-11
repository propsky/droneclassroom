import { isStable } from '../analysis/metrics';
import { hoverStick } from '../fc/command';
import { attitudeDeg } from '../fc/level';
import { axisRate, stickForRate, type RateAxis } from '../fc/rates';
import type { ControlFrame } from '../input/types';
import type { DemoRun } from '../maneuvers/demo';
import { tiltDeg } from '../math/quat';
import { add, DEG, length, type Vec3 } from '../math/vec3';
import { orbitSticks, sweptDeg, TREES } from './orbit';
import { STEP_MS } from '../physics/step';
import type { DroneState } from '../physics/state';
import { FlightSim, type SimConfig } from '../sim/flight-sim';
import { RATE_BODY } from '../physics/flight-model';
import { InputTimeline } from '../sim/input-timeline';
import type { FlightSample } from '../sim/sample';
import type { Side } from '../skills/types';
import type { Step, StepThrottle } from './types';

const MAX_MS = 20_000;
const LEAD_DEG = 20; // let go this early: the rate lag carries the rest (as the Backflip demo)
const LEVEL_GAIN = 5; // deg/s of rate per deg of attitude error [GUESS]
const BRAKE_GAIN = 0.12; // throttle per m/s of sink while levelling [GUESS]
const SETTLE = { tiltDeg: 10, rateDps: 30, vSpeed: 0.3, holdMs: 500 };
const TAIL_MS = 600;

/** Left mirrors roll and yaw. */
export const mirror = (axis: RateAxis, side: Side) => (side === 'left' && axis !== 'pitch' ? -1 : 1);

/**
 * The trick flown by a scripted pilot in Acro, step by step from `start` (released at once).
 * Its stick inputs replayed in the simulator give exactly these samples.
 */
export function flyTrick(steps: readonly Step[], side: Side, start: DroneState, origin: Vec3, config: SimConfig): DemoRun {
  const hover = hoverStick(config.fc, config.drone);
  const rates = config.fc.rates;
  // CREAFLY：提前放桿的角度是照原作模型的延遲調的；換成擬真模型（放桿後多轉比較多）就照比例提早
  const lagScale = (config.flight ?? RATE_BODY).rateLagS(config.drone) / config.drone.rateTimeConstantS;
  const timeline = new InputTimeline();
  const samples: FlightSample[] = [];
  const sim = new FlightSim(config, (s) => samples.push(s));
  sim.reset(config, start);
  let i = 0;
  let entered: { t: number; rot: FlightSample['rotation']; height: number; swept: number; pos: Vec3 } | null = null;
  let stableSince: number | null = null;
  for (let t = 0; t < MAX_MS; t += STEP_MS) {
    const s = sim.latest;
    const step = steps[i];
    if (s.state.crashed || !step) break;
    const height = s.state.pos.y - origin.y;
    entered ??= { t, rot: s.rotation, height, swept: 0, pos: s.state.pos };
    const tilt = tiltDeg(s.state.q);
    const upness = Math.cos(tilt * DEG); // 1 upright … −1 inverted
    const throttleFor = (th: StepThrottle): number => (typeof th === 'object' ? th.down + (th.up - th.down) * Math.max(0, upness) : th === 'hover' ? hover : th === 'altitude'
      ? Math.max(0.05, Math.min(0.95, hover / Math.sqrt(Math.max(Math.cos(tilt * DEG), 0.1)) + 0.15 * (entered!.height - height) - 0.1 * s.state.vel.y)) // thrust ∝ stick²
      : th);
    const att = attitudeDeg(s.state.q);
    const toward = (axis: 'roll' | 'pitch', target: number) => stickForRate(Math.max(-300, Math.min(300, LEVEL_GAIN * (target - att[axis]))), rates, axis);
    const frame: ControlFrame = { t, roll: 0, pitch: 0, yaw: 0, throttle: hover, arm: true, mode: 'acro' };
    let next = false;
    if (step.kind === 'rotate') {
      const sign = step.dir * mirror(step.axis, side);
      frame[step.axis] = sign * (step.stick ?? 1); // a loop is flown with part stick, a flip with full stick
      for (const [axis, v] of Object.entries(step.also ?? {}) as [RateAxis, number][]) frame[axis] = v * mirror(axis, side);
      frame.throttle = throttleFor(step.throttle);
      const lead = lagScale * (step.leadDeg ?? LEAD_DEG * (axisRate(step.stick ?? 1, rates, step.axis) / axisRate(1, rates, step.axis))); // slower rotation, less carry-over
      next = sign * (s.rotation[step.axis] - entered.rot[step.axis]) >= step.deg - lead;
    } else if (step.kind === 'orbit') {
      const o = { ...step, dir: (step.dir * mirror('yaw', side)) as 1 | -1 };
      const center = add(origin, TREES[o.tree]);
      Object.assign(frame, orbitSticks(o, center, s, config.drone, config.fc));
      entered.swept += sweptDeg(center, entered.pos, s.state.pos);
      entered.pos = s.state.pos;
      next = Math.abs(entered.swept) >= step.laps * 360;
    } else if (step.kind === 'hold') {
      if (step.roll !== undefined) frame.roll = toward('roll', step.roll * mirror('roll', side));
      if (step.pitch !== undefined) frame.pitch = toward('pitch', step.pitch);
      frame.throttle = throttleFor(step.throttle);
      next = step.until === 'slow' ? Math.hypot(s.state.vel.x, s.state.vel.z) < 1 : step.until === 'apex' ? s.state.vel.y <= 0 : t - entered.t >= (step.ms ?? 0);
    } else {
      frame.pitch = toward('pitch', 0);
      frame.roll = toward('roll', 0);
      const upright = tilt < 70;
      frame.throttle = upright ? Math.max(0.05, Math.min(0.95, hover / Math.sqrt(Math.max(Math.cos(tilt * DEG), 0.5)) + BRAKE_GAIN * -s.state.vel.y)) : 0.3;
      const settled = isStable(s, { ...SETTLE }) && length(s.state.vel) < 3;
      stableSince = settled ? stableSince ?? t : null;
      if (stableSince !== null && t - stableSince >= SETTLE.holdMs + TAIL_MS) break;
    }
    if (next) {
      i++;
      entered = null;
    }
    timeline.push(frame);
    sim.advanceTo(t + STEP_MS, timeline);
  }
  return { inputs: [...timeline.all()], samples };
}
