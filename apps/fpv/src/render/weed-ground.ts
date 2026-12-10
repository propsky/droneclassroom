import { FIGURE8, ROAD, terrainTop } from '../physics/figure8';
import { FIELD_HALF } from '../physics/obstacles';

/** Where weeds may grow and how high the ground is there. */
export interface WeedGround {
  allows(x: number, z: number): boolean;
  heightAt(x: number, z: number): number;
}

export const FLAT_GROUND: WeedGround = { allows: () => true, heightAt: () => 0 };

const CELL = 0.5; // m, road mask resolution
const MARGIN = 0.3; // m of bare ground past the road's edge

/**
 * The open field: no weeds on the figure-8 road where it is open to the sky (a mask rasterised once, so a lookup is cheap),
 * weeds stand on the hill's surface (over the tunnel: on top of the hill).
 */
export function fieldGround(): WeedGround {
  const n = Math.ceil((2 * FIELD_HALF) / CELL);
  const bare = new Uint8Array(n * n);
  const reach = FIGURE8.roadHalfWidth + MARGIN + CELL; // a cell is bare when its centre is within halfWidth + margin
  const span = Math.ceil(reach / CELL);
  for (const r of ROAD) { // centre-line points ≤ 1 m apart
    if (r.onA && terrainTop(r.x, r.z) > 0) continue; // inside the tunnel: the hill top above keeps its weeds
    const [ci, cj] = [Math.floor((r.x + FIELD_HALF) / CELL), Math.floor((r.z + FIELD_HALF) / CELL)];
    for (let i = ci - span; i <= ci + span; i++) for (let j = cj - span; j <= cj + span; j++) {
      if (i < 0 || j < 0 || i >= n || j >= n) continue;
      const [x, z] = [(i + 0.5) * CELL - FIELD_HALF, (j + 0.5) * CELL - FIELD_HALF];
      if (Math.hypot(x - r.x, z - r.z) <= FIGURE8.roadHalfWidth + MARGIN + CELL) bare[i * n + j] = 1;
    }
  }
  return {
    allows: (x, z) => {
      const [i, j] = [Math.floor((x + FIELD_HALF) / CELL), Math.floor((z + FIELD_HALF) / CELL)];
      return i < 0 || j < 0 || i >= n || j >= n || bare[i * n + j] === 0;
    },
    heightAt: terrainTop,
  };
}
