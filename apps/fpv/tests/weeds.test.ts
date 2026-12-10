import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { nearestCopy, WeedField, WEEDS } from '../src/render/weeds';
import { fieldGround } from '../src/render/weed-ground';
import { FIGURE8, HILL, ROAD, roadDistance, terrainTop, TUNNEL, worldOf } from '../src/physics/figure8';

/** Ground positions (x, z) of the weeds currently drawn. */
function shown(f: WeedField): string[] {
  const m = new THREE.Matrix4();
  const out: string[] = [];
  for (let i = 0; i < f.mesh.count; i++) {
    f.mesh.getMatrixAt(i, m);
    const e = m.elements; // a hidden weed has zero scale (decompose would report 1)
    if (Math.hypot(e[0]!, e[1]!, e[2]!) > 0) out.push(`${e[12]!.toFixed(3)},${e[14]!.toFixed(3)}`);
  }
  return out;
}

describe('weeds around the craft', () => {
  it('a pattern point maps to the copy within half a tile of the centre', () => {
    expect(nearestCopy(10, 0)).toBeCloseTo(10);
    expect(nearestCopy(90, 0)).toBeCloseTo(-10);
    expect(nearestCopy(10, 230)).toBeCloseTo(210);
  });

  it('only weeds within the radius are drawn, none on the launch pad', () => {
    const pad = { x: 15, z: 45 };
    const f = new WeedField(pad);
    f.follow({ x: 15, z: 45 });
    const pts = shown(f).map((k) => k.split(',').map(Number) as [number, number]);
    expect(pts.length).toBeGreaterThan(WEEDS.count * 0.6); // ~π/4 of the tile
    for (const [x, z] of pts) {
      expect(Math.hypot(x - 15, z - 45)).toBeLessThanOrEqual(WEEDS.radius + 1e-9);
      expect(Math.hypot(x - pad.x, z - pad.z)).toBeGreaterThanOrEqual(WEEDS.clear);
    }
  });

  it('weeds stay put on the ground as the craft flies on; far ones appear ahead', () => {
    const f = new WeedField({ x: 1000, z: 1000 });
    f.follow({ x: 0, z: 0 });
    const before = new Set(shown(f));
    f.follow({ x: 20, z: 0 });
    const after = shown(f);
    const kept = after.filter((k) => before.has(k));
    expect(kept.length).toBeGreaterThan(after.length * 0.5); // the overlap is the same weeds at the same spots
    expect(after.some((k) => Number(k.split(',')[0]) > WEEDS.radius)).toBe(true);
  });

  it('no weeds on the figure-8 road; on the hill they stand on its surface', () => {
    const ground = fieldGround();
    const onRoad = ROAD[Math.floor(ROAD.length * 0.15)]!; // the north-east loop, flat
    const f = new WeedField({ x: 1000, z: 1000 }, ground);
    f.follow(onRoad);
    const pts = shown(f).map((k) => k.split(',').map(Number) as [number, number]);
    expect(pts.length).toBeGreaterThan(WEEDS.count * 0.4); // the road takes only a strip of the circle
    for (const [x, z] of pts) expect(roadDistance(x, z)).toBeGreaterThan(FIGURE8.roadHalfWidth);
    const top = ROAD.reduce((a, r) => (r.y > a.y ? r : a)); // over the hill
    expect(top.y).toBeGreaterThan(HILL.height - 1);
    const hill = new WeedField({ x: 1000, z: 1000 }, ground);
    hill.follow(top);
    const m = new THREE.Matrix4();
    let onSlope = 0;
    for (let i = 0; i < hill.mesh.count; i++) {
      hill.mesh.getMatrixAt(i, m);
      const e = m.elements;
      if (Math.hypot(e[0]!, e[1]!, e[2]!) === 0) continue;
      expect(e[13]).toBeCloseTo(terrainTop(e[12]!, e[14]!), 4);
      if (e[13]! > 1) onSlope++;
    }
    expect(onSlope).toBeGreaterThan(100);
    const overTunnel = worldOf(TUNNEL.halfLength - 15, 0); // straight A runs under here (road B is 36 m off): the hill top keeps its weeds
    expect(ground.allows(overTunnel.x, overTunnel.z)).toBe(true);
    const inCut = worldOf(TUNNEL.halfLength + 10, 0);
    expect(ground.allows(inCut.x, inCut.z)).toBe(false);
  });

  it('three times the first density', () => {
    expect(WEEDS.count / WEEDS.tile ** 2).toBeCloseTo((3 * 1400) / 100 ** 2);
  });
});

