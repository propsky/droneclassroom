import { DEFAULT_DRONE } from '../src/config/drone';
import { BETAFLIGHT_DEFAULT } from '../src/fc/rates';
import { DEFAULT_THROTTLE } from '../src/fc/throttle';
import type { ControlFrame } from '../src/input/types';
import { BACKFLIP } from '../src/maneuvers/backflip';
import { maneuverStart } from '../src/maneuvers/demo';
import { ManeuverTracker } from '../src/maneuvers/phases';
import type { ManeuverDef } from '../src/maneuvers/types';
import { ARENAS } from '../src/physics/arena';
import { FlightSim, type SimConfig } from '../src/sim/flight-sim';
import { InputTimeline } from '../src/sim/input-timeline';
import type { FlightSample } from '../src/sim/sample';

export const FC = { rates: BETAFLIGHT_DEFAULT, throttle: DEFAULT_THROTTLE };
export const CONFIG: SimConfig = { drone: DEFAULT_DRONE, arena: ARENAS.grass, fc: FC };

/** Replays stick inputs from the maneuver start (released at t = 0), every physics step. */
export function replay(inputs: readonly ControlFrame[], def: ManeuverDef = BACKFLIP, config: SimConfig = CONFIG): FlightSample[] {
  const samples: FlightSample[] = [];
  const sim = new FlightSim(config, (s) => samples.push(s));
  sim.reset(config, maneuverStart(def, config));
  sim.advanceTo(inputs[inputs.length - 1]!.t + 2, new InputTimeline(inputs));
  return samples;
}

/** Runs the phase tracker over released samples; true if it reached Completed. */
export function completes(samples: readonly FlightSample[], hover: number, def: ManeuverDef = BACKFLIP): boolean {
  const tracker = new ManeuverTracker(def, hover);
  return samples.some((s) => tracker.feed(s, false, true).status === 'Completed');
}

/** Changes the inputs inside [from, to) ms. */
export function edit(inputs: readonly ControlFrame[], from: number, to: number, change: Partial<ControlFrame>): ControlFrame[] {
  return inputs.map((f) => (f.t >= from && f.t < to ? { ...f, ...change } : f));
}
