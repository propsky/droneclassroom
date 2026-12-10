/**
 * Feature switches. Set one to false to remove that feature: its controls disappear and it is
 * not drawn. No other code needs to change.
 */
export const FEATURES = {
  /** A. Trails of the two front motors (left red, right green) beside the centre line: they fix the attitude. */
  motorTrails: true,
  /** A2. Yellow nose-direction arrows along the trail every 0.2 s. */
  headingTicks: true,
  /** B. Hover the trail to see the state at that point; click to jump there (replay). */
  trailInspect: true,
  /** C. Colour the trail by phase, speed, throttle or vertical thrust. */
  trailColorBy: true,
  /** D. Small thrust arrows along the trail every 0.1 s (red when thrust points down). */
  thrustTicks: true,
  /** E. Attitude markers every 0.2 s: see-through craft (or grey disc, lite) + white thrust-axis line. */
  strobeGhosts: true,
} as const;
