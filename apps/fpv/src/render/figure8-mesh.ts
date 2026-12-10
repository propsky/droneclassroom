import { Mesh, MeshBuilder, Texture, TransformNode, type Material, type Scene } from '@babylonjs/core';
import { FIGURE8, HILL, hillAt, ROAD, terrainTop, TUNNEL, worldOf } from '../physics/figure8';
import { computeNormals, flat, lit, toMesh, type Geo } from './bjs';
import { paintGround } from './grass-material';
import { canvas, canvasTexture } from './textures';

const SINK = 0.02; // m, flat parts of the hill sit just under the field's ground plane (no z-fighting)
const ROAD_LIFT = 0.03; // m above the ground / hill it lies on: under a landed craft's body (its centre rests 0.11 m up)
const ACROSS = 8; // strips across the road, so it follows the hill's curve instead of cutting a chord through it
const DASH = 12; // m, one dash + gap of the centre line

/** Asphalt, white edge lines and a dashed yellow centre line (two-way road); across = u, along = v (one dash period). */
function roadTexture(scene: Scene) {
  const [c, ctx] = canvas(64, 128);
  ctx.fillStyle = '#3c3f44';
  ctx.fillRect(0, 0, 64, 128);
  ctx.fillStyle = '#f2f2f2';
  ctx.fillRect(2, 0, 2, 128);
  ctx.fillRect(60, 0, 2, 128);
  ctx.fillStyle = '#f2c230';
  ctx.fillRect(31, 0, 2, 64);
  return canvasTexture(scene, 'road', c, { clampU: true });
}

/** The road as one ribbon along the centre line, `ACROSS` strips wide; on the hill every vertex follows the ground under it. */
export function roadGeometry(): Geo {
  const w = FIGURE8.roadHalfWidth;
  const g: Geo = { positions: [], uvs: [], indices: [] };
  const row = ACROSS + 1;
  let along = 0;
  ROAD.forEach((r, i) => {
    if (i > 0) along += Math.hypot(r.x - ROAD[i - 1]!.x, r.z - ROAD[i - 1]!.z);
    for (let k = 0; k <= ACROSS; k++) {
      const side = (2 * k) / ACROSS - 1; // −1 left edge … +1 right edge of travel
      const [x, z] = [r.x - r.hz * w * side, r.z + r.hx * w * side];
      g.positions.push(x, (r.onA ? 0 : terrainTop(x, z)) + ROAD_LIFT, z);
      g.uvs!.push(k / ACROSS, along / DASH);
    }
    if (i > 0) {
      for (let k = 0; k < ACROSS; k++) {
        const a = row * (i - 1) + k;
        g.indices.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      }
    }
  });
  computeNormals(g);
  // 法向量一律朝上（繞序依道路方向可能相反）
  for (let i = 1; i < g.normals!.length; i += 3) {
    if (g.normals![i]! < 0) for (let k = -1; k <= 1; k++) g.normals![i + k] = -g.normals![i + k]!;
  }
  return g;
}

function road(scene: Scene): Mesh {
  const mesh = toMesh('road', roadGeometry(), scene);
  const tex = roadTexture(scene);
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  const mat = lit(scene, 'road', { map: tex, roughness: 0.8, doubleSided: true });
  mat.zOffset = -2; // 原作 polygonOffset：壓在地面上不閃
  mesh.material = mat;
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
function hill(scene: Scene, ground: Material): Mesh {
  const ps = stops(HILL.core + HILL.alongRadius, 1.5, TUNNEL.halfLength);
  const qs = stops(HILL.acrossRadius, 1.5, TUNNEL.halfWidth - 0.01);
  const g: Geo = { positions: [], indices: [] };
  for (const p of ps) for (const q of qs) {
    const w = worldOf(p, q);
    g.positions.push(w.x, surface(p, q) - SINK, w.z);
  }
  const at = (i: number, j: number) => i * qs.length + j;
  for (let i = 0; i + 1 < ps.length; i++) for (let j = 0; j + 1 < qs.length; j++) {
    const [pm, qm] = [(ps[i]! + ps[i + 1]!) / 2, (qs[j]! + qs[j + 1]!) / 2];
    if (Math.abs(qm) < TUNNEL.halfWidth && Math.abs(pm) > TUNNEL.halfLength && Math.abs(pm) < TUNNEL.halfLength + 0.01) continue; // tunnel mouth
    if ([ps[i]!, ps[i + 1]!].every((p) => [qs[j]!, qs[j + 1]!].every((q) => hillAt(p, q) === 0))) continue; // flat field
    g.indices.push(at(i, j), at(i, j + 1), at(i + 1, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1));
  }
  computeNormals(g);
  for (let i = 1; i < g.normals!.length; i += 3) {
    if (g.normals![i]! < 0) for (let k = -1; k <= 1; k++) g.normals![i + k] = -g.normals![i + k]!;
  }
  const mesh = toMesh('hill', paintGround(g), scene);
  mesh.material = ground;
  return mesh;
}

/** Flat quad strip from local (p, q, y) corners. */
function quads(rows: [number, number, number][][]): Geo {
  const g: Geo = { positions: [], indices: [] };
  for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < rows[i]!.length; j++) {
    const [a, b, c, d] = [rows[i]![j]!, rows[i]![j + 1]!, rows[i + 1]![j]!, rows[i + 1]![j + 1]!];
    for (const [p, q, y] of [a, b, c, c, b, d]) {
      const w = worldOf(p, q);
      g.indices.push(g.positions.length / 3);
      g.positions.push(w.x, y, w.z);
    }
  }
  return computeNormals(g);
}

/** Tunnel: concrete walls and ceiling, rock faces above both mouths, a row of ceiling lamps. */
function tunnel(scene: Scene, root: TransformNode): Mesh[] {
  const { halfLength: L, halfWidth: W, ceiling: T } = TUNNEL;
  const concrete = lit(scene, 'tunnel-concrete', { color: '#8d9096', doubleSided: true });
  const rock = lit(scene, 'tunnel-rock', { color: '#7a6f62', doubleSided: true });
  const ps = [-L, L];
  const out: Mesh[] = [];
  const add = (n: string, g: Geo, m: Material) => {
    const mesh = toMesh(n, g, scene);
    mesh.material = m;
    mesh.parent = root;
    out.push(mesh);
  };
  for (const s of [-1, 1]) add('tunnel-wall', quads([[[-L, s * W, 0], [L, s * W, 0]], [[-L, s * W, T], [L, s * W, T]]]), concrete);
  add('tunnel-ceiling', quads([ps.map((p): [number, number, number] => [p, -W, T]), ps.map((p): [number, number, number] => [p, W, T])]), concrete);
  const qs = Array.from({ length: 13 }, (_, k) => -W + (2 * W * k) / 12);
  for (const s of [-1, 1]) {
    add('tunnel-face', quads([qs.map((q): [number, number, number] => [s * L, q, T]), qs.map((q): [number, number, number] => [s * L, q, hillAt(s * L, q)])]), rock);
  }
  const boxes: Mesh[] = [];
  for (let p = -L + 5; p < L; p += 10) {
    const box = MeshBuilder.CreateBox('tunnel-lamp', { width: 0.6, height: 0.1, depth: 1.6 }, scene);
    const w = worldOf(p, 0);
    box.position.set(w.x, T - 0.06, w.z);
    boxes.push(box);
  }
  const lamps = Mesh.MergeMeshes(boxes, true, true)!;
  lamps.material = flat(scene, 'tunnel-lamp', '#fff3c4');
  lamps.parent = root;
  return out;
}

/** Figure-8 road, the hill at its crossing and the tunnel through it (the truck is drawn by `TruckView`). */
export function buildFigure8(scene: Scene, ground: Material): { root: TransformNode; casters: Mesh[]; receivers: Mesh[] } {
  const root = new TransformNode('figure8', scene);
  const r = road(scene);
  const h = hill(scene, ground);
  r.parent = h.parent = root;
  const t = tunnel(scene, root);
  return { root, casters: [h, ...t], receivers: [r, h, ...t] };
}
