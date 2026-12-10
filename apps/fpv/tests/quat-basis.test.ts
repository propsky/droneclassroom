import { describe, expect, it } from 'vitest';
import { fromBasis, rotate } from '../src/math/quat';
import { normalize, vec3, cross } from '../src/math/vec3';

describe('rotation from body axes', () => {
  it('maps body x, y, z onto the given right, up and back vectors', () => {
    const up = normalize(vec3(-0.9, 0.35, 0.2));
    const back = normalize(cross(vec3(0, 0, 1), up)); // any vector square to up
    const right = cross(up, back);
    const q = fromBasis(right, up, back);
    for (const [body, world] of [[vec3(1, 0, 0), right], [vec3(0, 1, 0), up], [vec3(0, 0, 1), back]] as const) {
      const r = rotate(q, body);
      expect(Math.hypot(r.x - world.x, r.y - world.y, r.z - world.z)).toBeLessThan(1e-9);
    }
  });
});
