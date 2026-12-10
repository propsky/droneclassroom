import { describe, expect, it } from 'vitest';
import { roadGeometry } from '../src/render/figure8-mesh';
import { terrainTop } from '../src/physics/figure8';
import { collisionRadiusM, DEFAULT_DRONE } from '../src/config/drone';

describe('road as drawn', () => {
  it('lies on the ground everywhere (flat, on the hill, in the tunnel): above it, and under a landed craft’s body', () => {
    const g = roadGeometry();
    const pos = g.getAttribute('position');
    const idx = g.getIndex()!;
    const bodyBottom = collisionRadiusM(DEFAULT_DRONE) - 0.02; // a craft resting on the ground: centre at its radius, body ~2 cm below that
    let onHill = 0;
    for (let i = 0; i < idx.count; i += 3) {
      const [a, b, c] = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
      const x = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
      const y = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
      const z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
      const top = terrainTop(x, z);
      const ground = y < 1 && top > 3 ? 0 : top; // under the hill: the tunnel floor
      if (ground > 1) onHill++;
      expect(y - ground).toBeGreaterThan(0);
      expect(y - ground).toBeLessThan(bodyBottom);
    }
    expect(onHill).toBeGreaterThan(100);
  });
});
