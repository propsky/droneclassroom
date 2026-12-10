import { t } from '../i18n/i18n';
import { fromAxisAngle, multiply, rotate, type Quat } from '../math/quat';
import { add, DEG, length, scale, vec3, type Vec3 } from '../math/vec3';
import { domeRoof, type Arena } from '../physics/arena';

export const EXTERNAL_VIEWS = ['side', 'three-quarter', 'chase', 'top-side', 'los'] as const;
export type ExternalView = (typeof EXTERNAL_VIEWS)[number];
export const viewLabel = (v: ExternalView): string => t(`view.${v}` as const);

export interface RigSettings {
  view: ExternalView;
  zoom: number; // distance multiplier; < 1 = closer
  chaseDistance: number; // m
  chaseHeight: number; // m
  orbitYawDeg: number; // mouse-drag rotation around the craft, added to the preset view
  orbitPitchDeg: number; // positive = camera higher
}

export const DEFAULT_RIG: RigSettings = { view: 'top-side', zoom: 1, chaseDistance: 5, chaseHeight: 1, orbitYawDeg: 0, orbitPitchDeg: 0 };
export const ZOOM_RANGE = [0.25, 4] as const;
/** Allowed camera elevation above the craft's horizon, deg (89 keeps lookAt away from straight down). */
export const ELEVATION_RANGE = [-20, 89] as const;

export interface Pose {
  position: Vec3;
  target: Vec3;
  fovDeg: number; // vertical
}

const BASE_DISTANCE: Record<ExternalView, number> = { side: 3.5, 'three-quarter': 4, chase: 0, 'top-side': 6, los: 0 };
export const EXTERNAL_FOV = 50;
/** LOS: the pilot stands behind the start point at eye height and watches the craft. [GUESS] */
export const LOS_EYE = { back: 10, height: 1.6 } as const;

/**
 * Camera heading that follows the craft's yaw only while it is roughly upright,
 * so a flip does not swing the side camera to the other side mid-manoeuvre.
 */
export class HeadingTracker {
  heading = 0; // rad, 0 = facing −Z

  update(q: Quat): number {
    const up = rotate(q, vec3(0, 1, 0));
    if (up.y > 0.5) {
      const fwd = rotate(q, vec3(0, 0, -1));
      this.heading = Math.atan2(-fwd.x, -fwd.z);
    }
    return this.heading;
  }

  reset(): void {
    this.heading = 0;
  }
}

/** External camera pose. Only reads the craft position; never touches simulation state. */
export function externalPose(p: Vec3, heading: number, s: RigSettings, arena: Arena): Pose {
  if (s.view === 'los') {
    // Fixed standing spot; zoom narrows the field of view like squinting at a far craft.
    const eye = vec3(arena.start.x, arena.start.y + LOS_EYE.height, arena.start.z + LOS_EYE.back);
    return { position: eye, target: p, fovDeg: Math.max(5, Math.min(90, EXTERNAL_FOV * s.zoom)) };
  }
  const preset = presetOffset(heading, s);
  const offset = orbit(preset.offset, s.orbitYawDeg, s.orbitPitchDeg);
  const target = add(p, orbit(preset.lookAhead, s.orbitYawDeg, 0));
  return { position: keepInside(add(p, offset), arena), target, fovDeg: EXTERNAL_FOV };
}

/** Orbit pitch limits for the current preset, so dragging past the limit leaves no dead zone. */
export function orbitPitchRange(s: RigSettings): [number, number] {
  const base = elevationDeg(presetOffset(0, s).offset);
  return [ELEVATION_RANGE[0] - base, ELEVATION_RANGE[1] - base];
}

function presetOffset(heading: number, s: RigSettings): { offset: Vec3; lookAhead: Vec3 } {
  const fwd = vec3(-Math.sin(heading), 0, -Math.cos(heading));
  const right = vec3(Math.cos(heading), 0, -Math.sin(heading));
  const up = vec3(0, 1, 0);
  const d = BASE_DISTANCE[s.view] * s.zoom;
  const none = vec3();
  switch (s.view) {
    case 'side':
      return { offset: add(scale(right, d), scale(up, 0.15 * d)), lookAhead: none };
    case 'three-quarter':
      return { offset: scale(add(add(scale(right, 0.62), scale(fwd, -0.62)), scale(up, 0.48)), d), lookAhead: none };
    case 'chase':
      return { offset: add(scale(fwd, -s.chaseDistance * s.zoom), scale(up, s.chaseHeight * s.zoom)), lookAhead: scale(fwd, 2) };
    case 'top-side':
    case 'los': // handled in externalPose; listed so the switch stays exhaustive
      return { offset: scale(add(scale(up, 0.85), scale(right, 0.5)), d), lookAhead: none };
  }
}

const elevationDeg = (v: Vec3): number => {
  const r = length(v);
  return r === 0 ? 0 : Math.asin(v.y / r) / DEG;
};

/** Rotates an offset about the world vertical (yaw) and raises/lowers its elevation (pitch). */
function orbit(v: Vec3, yawDeg: number, pitchDeg: number): Vec3 {
  const r = length(v);
  if (r === 0 || (yawDeg === 0 && pitchDeg === 0)) return v; // presets stay exact
  const az = Math.atan2(v.x, v.z) + yawDeg * DEG;
  const el = Math.max(ELEVATION_RANGE[0], Math.min(ELEVATION_RANGE[1], elevationDeg(v) + pitchDeg)) * DEG;
  return vec3(r * Math.cos(el) * Math.sin(az), r * Math.sin(el), r * Math.cos(el) * Math.cos(az));
}

/** Indoors the camera stays inside the room so walls never block the view. */
function keepInside(c: Vec3, arena: Arena): Vec3 {
  const clamp = (v: number, lim: number) => Math.max(-lim, Math.min(lim, v));
  if (arena.dome) {
    // Over the stands is fine; stay inside the outer wall and under the curved roof.
    const r = Math.hypot(c.x, c.z);
    const k = r > arena.dome.outerRadius - 1 ? (arena.dome.outerRadius - 1) / r : 1;
    const x = c.x * k;
    const z = c.z * k;
    return { x, y: Math.max(0.3, Math.min(c.y, domeRoof(arena.dome, Math.hypot(x, z)) - 0.3)), z };
  }
  const y = Math.max(0.3, arena.ceiling === null ? c.y : Math.min(c.y, arena.ceiling - 0.3));
  if (arena.ceiling === null) return { ...c, y };
  return { x: clamp(c.x, arena.halfX + 3), y, z: clamp(c.z, arena.halfZ - 0.3) };
}

/** Goggle camera: on the nose, tilted up by `uptiltDeg` about the body X axis. */
export function gogglePose(p: Vec3, q: Quat, uptiltDeg: number): { position: Vec3; q: Quat } {
  return {
    position: add(p, rotate(q, vec3(0, 0.015, -0.07))),
    q: multiply(q, fromAxisAngle(vec3(1, 0, 0), uptiltDeg * DEG)),
  };
}

/** Horizontal FOV → vertical FOV for a given aspect (Three.js uses vertical). */
export const verticalFov = (horizontalDeg: number, aspect: number): number =>
  (2 * Math.atan(Math.tan((horizontalDeg * DEG) / 2) / aspect)) / DEG;
