import * as THREE from 'three';
import { FIGURE8, HILL, hillAt, ROAD, terrainTop, TUNNEL, worldOf } from '../physics/figure8';
import { paintGround } from './grass-material';

const SINK = 0.02; // m, flat parts of the hill sit just under the field's ground plane (no z-fighting)
const ROAD_LIFT = 0.03; // m above the ground / hill it lies on: under a landed craft's body (its centre rests 0.11 m up)
const ACROSS = 8; // strips across the road, so it follows the hill's curve instead of cutting a chord through it
const DASH = 12; // m, one dash + gap of the centre line

/** Asphalt, white edge lines and a dashed yellow centre line (two-way road); across = u, along = v (one dash period). */
function roadTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.fillStyle = '#3c3f44';
  ctx.fillRect(0, 0, 64, 128);
  ctx.fillStyle = '#f2f2f2';
  ctx.fillRect(2, 0, 2, 128);
  ctx.fillRect(60, 0, 2, 128);
  ctx.fillStyle = '#f2c230';
  ctx.fillRect(31, 0, 2, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** The road as one ribbon along the centre line, `ACROSS` strips wide; on the hill every vertex follows the ground under it. */
export function roadGeometry(): THREE.BufferGeometry {
  const w = FIGURE8.roadHalfWidth;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const row = ACROSS + 1;
  let along = 0;
  ROAD.forEach((r, i) => {
    if (i > 0) along += Math.hypot(r.x - ROAD[i - 1]!.x, r.z - ROAD[i - 1]!.z);
    for (let k = 0; k <= ACROSS; k++) {
      const side = (2 * k) / ACROSS - 1; // −1 left edge … +1 right edge of travel
      const [x, z] = [r.x - r.hz * w * side, r.z + r.hx * w * side];
      pos.push(x, (r.onA ? 0 : terrainTop(x, z)) + ROAD_LIFT, z);
      uv.push(k / ACROSS, along / DASH);
    }
    if (i > 0) {
      for (let k = 0; k < ACROSS; k++) {
        const a = row * (i - 1) + k;
        idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function road(): THREE.Mesh {
  const mesh = new THREE.Mesh(roadGeometry(), new THREE.MeshLambertMaterial({ map: roadTexture(), side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
  mesh.userData.shadow = 'receive';
  return mesh;
}

/** Grid stops, with a sample just inside and just outside each sharp edge (cut walls, portals). */
function stops(half: number, step: number, edge: number): number[] {
  const out = new Set<number>();
  for (let v = -half; v <= half + 1e-9; v += step) out.add(Math.round(v * 1000) / 1000);
  for (const s of [-1, 1]) for (const v of [edge - 0.01, edge, edge + 0.01]) out.add(s * v);
  return [...out].sort((a, b) => a - b);
}

/** Hill height as drawn: 0 in the open cuts, hill top over the tunnel. */
const surface = (p: number, q: number) => (Math.abs(q) < TUNNEL.halfWidth && Math.abs(p) > TUNNEL.halfLength ? 0 : hillAt(p, q));

/** The hill as a height grid (the tunnel mouths left open), with the field's ground material. */
function hill(ground: THREE.Material): THREE.Mesh {
  const ps = stops(HILL.core + HILL.alongRadius, 1.5, TUNNEL.halfLength);
  const qs = stops(HILL.acrossRadius, 1.5, TUNNEL.halfWidth - 0.01);
  const pos: number[] = [];
  for (const p of ps) for (const q of qs) {
    const w = worldOf(p, q);
    pos.push(w.x, surface(p, q) - SINK, w.z);
  }
  const idx: number[] = [];
  const at = (i: number, j: number) => i * qs.length + j;
  for (let i = 0; i + 1 < ps.length; i++) for (let j = 0; j + 1 < qs.length; j++) {
    const [pm, qm] = [(ps[i]! + ps[i + 1]!) / 2, (qs[j]! + qs[j + 1]!) / 2];
    if (Math.abs(qm) < TUNNEL.halfWidth && Math.abs(pm) > TUNNEL.halfLength && Math.abs(pm) < TUNNEL.halfLength + 0.01) continue; // tunnel mouth
    if ([ps[i]!, ps[i + 1]!].every((p) => [qs[j]!, qs[j + 1]!].every((q) => hillAt(p, q) === 0))) continue; // flat field
    idx.push(at(i, j), at(i, j + 1), at(i + 1, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(paintGround(g), ground);
}

/** Flat quad strip from local (p, q, y) corners; returns the positions of two triangles per quad. */
function quads(rows: [number, number, number][][]): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < rows[i]!.length; j++) {
    const [a, b, c, d] = [rows[i]![j]!, rows[i]![j + 1]!, rows[i + 1]![j]!, rows[i + 1]![j + 1]!];
    for (const [p, q, y] of [a, b, c, c, b, d]) {
      const w = worldOf(p, q);
      pos.push(w.x, y, w.z);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Tunnel: concrete walls and ceiling, rock faces above both mouths, a row of ceiling lamps. */
function tunnel(): THREE.Group {
  const { halfLength: L, halfWidth: W, ceiling: T } = TUNNEL;
  const concrete = new THREE.MeshLambertMaterial({ color: '#8d9096', side: THREE.DoubleSide });
  const rock = new THREE.MeshLambertMaterial({ color: '#7a6f62', side: THREE.DoubleSide });
  const ps = [-L, L];
  const group = new THREE.Group();
  for (const s of [-1, 1]) group.add(new THREE.Mesh(quads([[[-L, s * W, 0], [L, s * W, 0]], [[-L, s * W, T], [L, s * W, T]]]), concrete));
  group.add(new THREE.Mesh(quads([ps.map((p): [number, number, number] => [p, -W, T]), ps.map((p): [number, number, number] => [p, W, T])]), concrete));
  const qs = Array.from({ length: 13 }, (_, k) => -W + (2 * W * k) / 12);
  for (const s of [-1, 1]) {
    const face = quads([qs.map((q): [number, number, number] => [s * L, q, T]), qs.map((q): [number, number, number] => [s * L, q, hillAt(s * L, q)])]);
    group.add(new THREE.Mesh(face, rock));
  }
  const lamp = new THREE.MeshBasicMaterial({ color: '#fff3c4' });
  for (let p = -L + 5; p < L; p += 10) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.1, 1.6), lamp);
    const w = worldOf(p, 0);
    box.position.set(w.x, T - 0.06, w.z);
    group.add(box);
  }
  return group;
}

/** Figure-8 road, the hill at its crossing and the tunnel through it (the truck is drawn by `TruckView`). */
export function buildFigure8(ground: THREE.Material): THREE.Group {
  return new THREE.Group().add(road(), hill(ground), tunnel());
}
