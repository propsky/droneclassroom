import { describe, expect, it } from 'vitest';
import { fromAxisAngle, IDENTITY, rotate } from '../src/math/quat';
import { DEG, dot, length, normalize, sub, vec3 } from '../src/math/vec3';
import { ARENAS } from '../src/physics/arena';
import { DEFAULT_RIG, ELEVATION_RANGE, externalPose, gogglePose, HeadingTracker, orbitPitchRange, verticalFov } from '../src/render/camera-rig';

/** These tests are about the side camera; the app's default view is chase. */
const SIDE = { ...DEFAULT_RIG, view: 'side' as const };

const p = vec3(0, 5, 0);
const dir = (pose: { position: typeof p; target: typeof p }) => normalize(sub(pose.target, pose.position));

describe('external cameras', () => {
  it('side view looks across the flight direction, so pitch rotation is seen edge-on', () => {
    const pose = externalPose(p, 0, SIDE, ARENAS.grass);
    expect(Math.abs(dot(dir(pose), vec3(0, 0, -1)))).toBeLessThan(0.01); // perpendicular to heading
    expect(pose.position.x).toBeGreaterThan(p.x); // from the right side
  });

  it('chase sits behind and above the craft, at the chosen distance', () => {
    const pose = externalPose(p, 0, { ...DEFAULT_RIG, view: 'chase', chaseDistance: 4, chaseHeight: 1.5 }, ARENAS.grass);
    expect(pose.position).toEqual({ x: 0, y: 6.5, z: 4 });
  });

  it('zoom scales the distance', () => {
    const far = externalPose(p, 0, { ...SIDE, zoom: 2 }, ARENAS.grass);
    const near = externalPose(p, 0, { ...SIDE, zoom: 0.5 }, ARENAS.grass);
    expect(far.position.x - p.x).toBeCloseTo(4 * (near.position.x - p.x));
  });

  it('stays inside the gym and above the floor', () => {
    const corner = vec3(21, 0.2, -49);
    for (const view of ['side', 'three-quarter', 'chase', 'top-side'] as const) {
      const c = externalPose(corner, 0, { ...DEFAULT_RIG, view, zoom: 4 }, ARENAS.gym).position;
      expect(Math.abs(c.x)).toBeLessThanOrEqual(24.5);
      expect(c.z).toBeGreaterThanOrEqual(-49.7);
      expect(c.y).toBeGreaterThanOrEqual(0.3);
      expect(c.y).toBeLessThanOrEqual(14.7);
    }
  });

  it('drag orbit swings the side camera around the craft at the same distance', () => {
    const base = externalPose(p, 0, SIDE, ARENAS.grass);
    const behind = externalPose(p, 0, { ...SIDE, orbitYawDeg: -90 }, ARENAS.grass); // = dragging right by 300 px
    expect(behind.position.z).toBeGreaterThan(p.z + 3); // moved from the right side to behind
    expect(Math.abs(behind.position.x - p.x)).toBeLessThan(0.01);
    expect(length(sub(behind.position, p))).toBeCloseTo(length(sub(base.position, p)));
    expect(behind.target).toEqual(p);
  });

  it('drag pitch raises the camera but never past straight down', () => {
    const [, hi] = orbitPitchRange(SIDE);
    const top = externalPose(p, 0, { ...SIDE, orbitPitchDeg: hi + 50 }, ARENAS.grass);
    const el = Math.asin(normalize(sub(top.position, p)).y) / DEG;
    expect(el).toBeCloseTo(ELEVATION_RANGE[1]);
  });

  it('chase keeps looking past the craft after orbiting to the front', () => {
    const pose = externalPose(p, 0, { ...DEFAULT_RIG, view: 'chase', orbitYawDeg: 180 }, ARENAS.grass);
    expect(pose.position.z).toBeLessThan(p.z); // in front (−Z is forward)
    expect(dot(dir(pose), vec3(0, 0, 1))).toBeGreaterThan(0.5); // looking back toward the craft
  });

  it('keeps its heading through a flip instead of swinging to the other side', () => {
    const tracker = new HeadingTracker();
    tracker.update(fromAxisAngle(vec3(0, 1, 0), 30 * DEG));
    const inverted = fromAxisAngle(vec3(1, 0, 0), 180 * DEG); // upside down, nose backwards
    expect(tracker.update(inverted)).toBeCloseTo(30 * DEG);
  });
});

describe('goggle camera', () => {
  it('tilts the view up by the camera angle', () => {
    const look = rotate(gogglePose(p, IDENTITY, 25).q, vec3(0, 0, -1));
    expect(Math.asin(look.y) / DEG).toBeCloseTo(25);
  });

  it('converts horizontal FOV to vertical for the viewport aspect', () => {
    expect(verticalFov(90, 1)).toBeCloseTo(90);
    expect(verticalFov(120, 4 / 3)).toBeLessThan(120);
  });
});
