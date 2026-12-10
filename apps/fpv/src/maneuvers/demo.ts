import { isStable } from '../analysis/metrics';
import { hoverStick } from '../fc/command';
import { stickForRate } from '../fc/rates';
import type { ControlFrame } from '../input/types';
import { fromAxisAngle, rotate, tiltDeg } from '../math/quat';
import { DEG, vec3 } from '../math/vec3';
import { airborneAt, type DroneState } from '../physics/state';
import { STEP_MS } from '../physics/step';
import { FlightSim, type SimConfig } from '../sim/flight-sim';
import { InputTimeline } from '../sim/input-timeline';
import type { FlightSample } from '../sim/sample';
import type { DemoParams, ManeuverDef } from './types';

const MAX_DEMO_MS = 8000;
const TAIL_MS = 800; // keep flying this long after the recovery is stable
const LEVEL_GAIN = 5; // deg/s of rate per deg of attitude error [GUESS: gentle, no overshoot]
const BRAKE_GAIN = 0.12; // throttle per m/s of sink while recovering [GUESS]
const COAST_MS = 150; // centre the stick after the release before fine levelling, like a pilot does

/** The maneuver's start state above the arena's start point. */
export function maneuverStart(def: ManeuverDef, config: SimConfig): DroneState {
  const { start } = def;
  const q = fromAxisAngle(vec3(1, 0, 0), start.pitchDeg * DEG);
  const p = config.arena.start;
  return airborneAt(vec3(p.x, p.y + start.altitude, p.z), q, rotate(q, vec3(0, 0, -start.speed)));
}


/** Nose-up angle relative to level, deg (+ = nose up), read from the world up vector in body axes. */
function noseUpDeg(s: FlightSample): number {
  const { q } = s.state;
  const up = rotate({ w: q.w, x: -q.x, y: -q.y, z: -q.z }, vec3(0, 1, 0));
  return Math.atan2(-up.z, up.y) / DEG;
}

/** Right-side-down angle relative to level, deg (+ = rolled right). */
function rollRightDeg(s: FlightSample): number {
  const { q } = s.state;
  const up = rotate({ w: q.w, x: -q.x, y: -q.y, z: -q.z }, vec3(0, 1, 0));
  return Math.atan2(-up.x, up.y) / DEG;
}

export interface DemoRun {
  inputs: ControlFrame[]; // sim time from 0 (the demo starts released, no hold)
  samples: FlightSample[]; // every physics step
}

/**
 * A scripted pilot flies the maneuver once in closed loop (hover → punch → rotate about the
 * maneuver's axis → release → brake → level). Its stick inputs become the demo recording; the same inputs replayed in the
 * simulator give exactly these samples.
 */
export function generateDemo(def: ManeuverDef, params: DemoParams, config: SimConfig): DemoRun {
  const hover = hoverStick(config.fc, config.drone);
  const rates = config.fc.rates;
  const timeline = new InputTimeline();
  const samples: FlightSample[] = [];
  const sim = new FlightSim(config, (s) => samples.push(s));
  sim.reset(config, maneuverStart(def, config));
  let stage: 'hover' | 'punch' | 'flip' | 'recover' = 'hover';
  let rot0 = 0;
  let releasedAt = 0;
  let stableSince: number | null = null;
  for (let t = 0; t < MAX_DEMO_MS; t += STEP_MS) {
    const s = sim.latest;
    if (s.state.crashed) break;
    const turned = def.direction * (s.rotation[def.axis] - rot0);
    if (stage === 'hover' && t >= params.hoverMs) stage = 'punch';
    if (stage === 'punch' && t >= params.hoverMs + params.punchMs) {
      stage = 'flip';
      rot0 = s.rotation[def.axis];
    }
    if (stage === 'flip' && turned >= params.releaseDeg) {
      stage = 'recover';
      releasedAt = t;
    }
    const frame: ControlFrame = { t, roll: 0, pitch: 0, yaw: 0, throttle: hover, arm: true, mode: 'acro' };
    if (stage === 'punch') frame.throttle = params.punchThrottle;
    if (stage === 'flip') {
      frame[def.axis] = def.direction;
      frame.throttle = params.holdHover ? hover : params.flipThrottle;
    }
    if (stage === 'recover') {
      const tilt = tiltDeg(s.state.q);
      const level = (deg: number) => Math.max(-300, Math.min(300, LEVEL_GAIN * deg));
      const coasting = t - releasedAt < COAST_MS;
      frame.pitch = coasting ? 0 : stickForRate(level(noseUpDeg(s)), rates, 'pitch');
      frame.roll = coasting ? 0 : stickForRate(level(-rollRightDeg(s)), rates, 'roll');
      const upright = tilt < 70;
      const tiltComp = hover / Math.sqrt(Math.max(Math.cos(tilt * DEG), 0.5));
      const braking = upright && t - releasedAt >= (params.brakeDelayMs ?? 0);
      frame.throttle = braking ? Math.max(0.05, Math.min(0.95, tiltComp + BRAKE_GAIN * -s.state.vel.y)) : params.holdHover ? hover : params.flipThrottle;
      if (!isStable(s, def.recovery)) stableSince = null;
      else if (stableSince === null) stableSince = t;
      else if (t - stableSince >= def.recovery.holdMs + TAIL_MS) break;
    }
    timeline.push(frame);
    sim.advanceTo(t + STEP_MS, timeline);
  }
  return { inputs: [...timeline.all()], samples };
}

/** Demo stick input at demo time `at` ms (inputs are spaced one physics step apart), or null. */
export function demoFrameAt(run: DemoRun, at: number): ControlFrame | null {
  const last = run.inputs[run.inputs.length - 1];
  if (!last || at < 0 || at > last.t) return null;
  return run.inputs[Math.min(run.inputs.length - 1, Math.round(at / STEP_MS))] ?? null;
}
