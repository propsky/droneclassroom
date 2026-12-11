import { t } from '../i18n/i18n';
import type { FcSettings } from '../fc/command';
import { airborneAt, type DroneState } from '../physics/state';
import type { SimConfig } from '../sim/flight-sim';
import { generateDemo, type DemoRun } from './demo';
import { ManeuverTracker } from './phases';
import type { ManeuverDef, MistakeDef, PhaseId } from './types';

// Setting up a maneuver for one run: options applied, mistakes, demo runs, segment starts.

/** The maneuver as configured: start altitude and demo parameters from the options. */
export function effectiveManeuver(c: { maneuver: ManeuverDef | null; startAltitude: number; demo: ManeuverDef['demo'] | null }): ManeuverDef | null {
  const m = c.maneuver;
  return m && { ...m, start: { ...m.start, altitude: c.startAltitude }, demo: c.demo ?? m.demo };
}

/** Generated demo runs, cached by everything that changes them (each one is a full closed-loop flight). */
export class DemoRuns {
  private cache = new Map<string, DemoRun>();

  get(def: ManeuverDef, config: SimConfig & { fc: FcSettings }, mistake: MistakeDef | null = null): DemoRun {
    const params = { ...def.demo, ...mistake?.demo };
    const key = JSON.stringify([def.id, def.direction, params, def.start, config.fc, config.arena.id, config.flight?.id]);
    let run = this.cache.get(key);
    if (!run) {
      if (this.cache.size > 8) this.cache.clear(); // settings changes make old runs useless
      run = generateDemo(def, params, config);
      this.cache.set(key, run);
    }
    return run;
  }
}

/** Segment practice: start mid-air where the demo enters `segment`, with its state and throttle. */
export function segmentStart(def: ManeuverDef, hover: number, run: DemoRun, segment: PhaseId):
  { start: DroneState; from: { phase: PhaseId; turned: number }; releaseThrottle: number; demoOffset: number } {
  const probe = new ManeuverTracker(def, hover);
  const at = run.samples.find((s) => probe.feed(s, false, true).phase === segment);
  if (!at) throw new Error(t('error.segmentStart'));
  return {
    start: airborneAt(at.state.pos, at.state.q, at.state.vel, at.state.omega),
    from: { phase: segment, turned: probe.view.turned }, releaseThrottle: at.input.throttle, demoOffset: at.t,
  };
}
