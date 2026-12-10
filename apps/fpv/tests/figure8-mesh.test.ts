import { describe, expect, it } from 'vitest';
import { roadGeometry } from '../src/render/figure8-mesh';
import { terrainTop } from '../src/physics/figure8';
import { collisionRadiusM, DEFAULT_DRONE } from '../src/config/drone';

describe('road as drawn', () => {
  it('lies on the ground everywhere (flat, on the hill, in the tunnel): above it, and under a landed craft’s body', () => {
    const g = roadGeometry();
    const p = g.positions;
    const idx = g.indices;
    const bodyBottom = collisionRadiusM(DEFAULT_DRONE) - 0.02; // a craft resting on the ground: centre at its radius, body ~2 cm below that
    let onHill = 0;
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i]! * 3, idx[i + 1]! * 3, idx[i + 2]! * 3];
      const x = (p[a]! + p[b]! + p[c]!) / 3;
      const y = (p[a + 1]! + p[b + 1]! + p[c + 1]!) / 3;
      const z = (p[a + 2]! + p[b + 2]! + p[c + 2]!) / 3;
      const top = terrainTop(x, z);
      const ground = y < 1 && top > 3 ? 0 : top; // under the hill: the tunnel floor
      if (ground > 1) onHill++;
      expect(y - ground).toBeGreaterThan(0);
      expect(y - ground).toBeLessThan(bodyBottom);
    }
    expect(onHill).toBeGreaterThan(100);
  });
});
