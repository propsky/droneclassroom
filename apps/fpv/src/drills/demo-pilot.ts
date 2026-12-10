import { hoverStick } from '../fc/command';
import { ANGLE_LIMIT_DEG } from '../fc/level';
import type { ControlFrame } from '../input/types';
import { stickForRate } from '../fc/rates';
import type { DemoRun } from '../maneuvers/demo';
import { DEG, sub, vec3, type Vec3 } from '../math/vec3';
import { FlightSim, type SimConfig } from '../sim/flight-sim';
import { InputTimeline } from '../sim/input-timeline';
import type { FlightSample } from '../sim/sample';
import type { DrillRun } from './drill-run';
import { headingVector, toPoint } from './geometry';

/** Where the demo pilot wants to be at a moment, pad-local (null = the plan is over). */
export interface Setpoint {
  pos: Vec3;
  vel: Vec3; // feed-forward
  headingDeg: number;
}

/** How the scripted pilot flies; mistakes are other values of the same knobs. */
export interface PilotStyle {
  posGain: number; // m/s² per m of position error (0 = no position hold)
  velGain: number; // m/s² per m/s of velocity error
  altGain: number; // m/s² per m of height error
  altDamp: number; // m/s² per m/s of climb-rate error
  tiltComp: boolean; // add throttle when tilted (false: loses height when pitching)
  bias: { roll: number; pitch: number }; // constant stick offset
  cutBelow: number | null; // chops the throttle below this height (m)
  maxTiltDeg: number;
}

export const STEADY: PilotStyle = { posGain: 1.2, velGain: 1.8, altGain: 4, altDamp: 3, tiltComp: true, bias: { roll: 0, pitch: 0 }, cutBelow: null, maxTiltDeg: 35 };

const STEP_MS = 2;
const TAIL_MS = 600;
const G = 9.81;
const clamp = (v: number, lim: number) => Math.max(-lim, Math.min(lim, v));
const wrap = (d: number) => ((((d % 360) + 540) % 360) - 180);

/** One Angle-mode stick frame toward the setpoint (position → tilt, height → throttle, heading → yaw rate). */
function control(s: FlightSample, sp: Setpoint, style: PilotStyle, origin: Vec3, hover: number, config: SimConfig, t: number): ControlFrame {
  const p = toPoint(s, origin);
  const err = sub(sp.pos, p.pos);
  let ax = style.posGain * err.x + style.velGain * (sp.vel.x - p.vel.x);
  let az = style.posGain * err.z + style.velGain * (sp.vel.z - p.vel.z);
  const amax = G * Math.tan(style.maxTiltDeg * DEG);
  const a = Math.hypot(ax, az);
  if (a > amax) [ax, az] = [(ax * amax) / a, (az * amax) / a];
  const fwd = headingVector(p.headingDeg);
  const right = vec3(-fwd.z, 0, fwd.x);
  const pitch = Math.atan((ax * fwd.x + az * fwd.z) / G) / DEG / ANGLE_LIMIT_DEG + style.bias.pitch;
  const roll = Math.atan((ax * right.x + az * right.z) / G) / DEG / ANGLE_LIMIT_DEG + style.bias.roll;
  const yawRate = clamp(3 * wrap(sp.headingDeg - p.headingDeg), 150);
  const lift = 1 + (style.altGain * err.y + style.altDamp * (sp.vel.y - p.vel.y)) / G;
  const tilt = style.tiltComp ? Math.cos(Math.min(60, p.tiltDeg) * DEG) : 1;
  let throttle = Math.max(0.02, Math.min(0.95, (hover * lift) / tilt));
  if (style.cutBelow !== null && p.pos.y < style.cutBelow) throttle = 0.02;
  return { t, roll: clamp(roll, 1), pitch: clamp(pitch, 1), yaw: stickForRate(yawRate, config.fc.rates, 'yaw'), throttle, arm: true, mode: 'angle' };
}

/**
 * The drill flown by a scripted pilot in Angle mode, released at once from the drill's start.
 * Like the maneuver demos, its stick inputs replayed in the simulator give exactly these samples.
 */
export function flyDrill(run: DrillRun, plan: (t: number) => Setpoint | null, style: PilotStyle, config: SimConfig, maxMs = 120_000): DemoRun {
  const hover = hoverStick(config.fc, config.drone);
  const timeline = new InputTimeline();
  const samples: FlightSample[] = [];
  const sim = new FlightSim(config, (s) => samples.push(s));
  sim.reset(config, run.startState());
  let endAt: number | null = null;
  let last: Setpoint | null = null;
  for (let t = 0; t < maxMs; t += STEP_MS) {
    const s = sim.latest;
    if (s.state.crashed || (endAt !== null && t >= endAt)) break;
    const sp: Setpoint | null = plan(t) ?? last;
    if (!sp) break;
    if (plan(t) === null || s.state.landed) endAt ??= t + TAIL_MS;
    last = sp;
    timeline.push(control(s, sp, style, run.origin, hover, config, t));
    sim.advanceTo(t + STEP_MS, timeline);
  }
  return { inputs: [...timeline.all()], samples };
}
