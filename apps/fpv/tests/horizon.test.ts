import { describe, expect, it } from 'vitest';
import { fromAxisAngle, IDENTITY, multiply } from '../src/math/quat';
import { DEG, vec3 } from '../src/math/vec3';
import { cameraView, elevationDir, headingDeg, horizonLine, horizonSegment, project } from '../src/render/horizon';
import { gogglePose } from '../src/render/camera-rig';

const FOV = 90;
const at = (q: Parameters<typeof cameraView>[0]) => cameraView(q, FOV, 4 / 3);

describe('goggle horizon', () => {
  it('a level craft with a 25° uptilt camera sees the horizon below the centre', () => {
    const v = at(gogglePose(vec3(), IDENTITY, 25).q);
    const seg = horizonSegment(v)!;
    const expected = -Math.tan(25 * DEG) / Math.tan(45 * DEG);
    expect(seg[0].y).toBeCloseTo(expected);
    expect(seg[1].y).toBeCloseTo(expected); // level: horizontal line
  });

  it('marks the lower side as ground and the upper side as sky', () => {
    const { a, b, c } = horizonLine(at(IDENTITY));
    expect(a * 0 + b * -0.5 + c).toBeLessThan(0); // below centre = ground
    expect(a * 0 + b * 0.5 + c).toBeGreaterThan(0);
  });

  it('rolling right tilts the horizon so its right end goes up (as seen in the goggles)', () => {
    const rolled = fromAxisAngle(vec3(0, 0, 1), -20 * DEG); // right side down
    const [l, r] = horizonSegment(at(rolled))!;
    expect(r.y).toBeGreaterThan(l.y);
    expect(Math.atan2(r.y - l.y, (r.x - l.x) * (4 / 3)) / DEG).toBeCloseTo(20, 0);
  });

  it('upside down, ground is at the top of the picture', () => {
    const inverted = fromAxisAngle(vec3(0, 0, 1), 180 * DEG);
    const { a, b, c } = horizonLine(at(inverted));
    expect(a * 0 + b * 0.5 + c).toBeLessThan(0);
  });

  it('pitch ladder marks project at the matching elevation', () => {
    const v = at(IDENTITY);
    expect(project(v, elevationDir(v, 10))!.y).toBeCloseTo(Math.tan(10 * DEG));
    expect(project(v, elevationDir(v, -20))!.y).toBeCloseTo(-Math.tan(20 * DEG));
  });

  it('heading is 0 at the start direction and 90 after yawing right', () => {
    expect(headingDeg(IDENTITY)).toBeCloseTo(0);
    expect(headingDeg(fromAxisAngle(vec3(0, 1, 0), -90 * DEG))).toBeCloseTo(90);
    expect(headingDeg(multiply(fromAxisAngle(vec3(0, 1, 0), 90 * DEG), fromAxisAngle(vec3(1, 0, 0), 10 * DEG)))).toBeCloseTo(270);
  });
});
