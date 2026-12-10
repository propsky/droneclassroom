import { Mesh, MeshBuilder, TransformNode, Vector3, type Scene } from '@babylonjs/core';
import { DOME, domeRoof } from '../physics/arena';
import { DRUMS } from '../physics/obstacles';
import { flat, lit, srgb, toMesh, type Geo } from './bjs';
import type { ArenaBuild } from './arena-gym';
import { buildDrum } from './obstacle-meshes';
import { canvas, canvasTexture } from './textures';

const STAND_TOP = 22; // m, top row of the seating bowl [GUESS]
const FRONT_WALL = 1.2; // m, wall in front of the first row
const ROW_DEPTH = 1.1;
const SCREEN_Z = -(DOME.flyRadius + 3); // big screen at the −Z end: direction landmark

/** 36 roof lamps spread over the roof: 12 on a 25 m ring and 24 on a 55 m ring, 1.5 m under the roof. */
export const DOME_LAMPS: readonly Vector3[] = ([[25, 12], [55, 24]] as const).flatMap(([radius, count]) =>
  Array.from({ length: count }, (_, k) => {
    const a = (k / count) * Math.PI * 2;
    return new Vector3(Math.sin(a) * radius, domeRoof(DOME, radius) - 1.5, Math.cos(a) * radius);
  }));

/** Artificial turf: 5 m mowing stripes (motion cue), boundary and centre circle. */
function turfTexture(scene: Scene) {
  const size = 1024;
  const [c, ctx] = canvas(size, size);
  const px = size / (2 * DOME.outerRadius); // pixels per metre
  for (let i = 0; i * 5 * px < size; i++) {
    ctx.fillStyle = i % 2 ? '#3f8f3a' : '#367f33';
    ctx.fillRect(0, i * 5 * px, size, 5 * px + 1);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 0.25 * px;
  const mid = size / 2;
  for (const r of [9, DOME.flyRadius - 2]) {
    ctx.beginPath();
    ctx.arc(mid, mid, r * px, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(mid - (DOME.flyRadius - 2) * px, mid);
  ctx.lineTo(mid + (DOME.flyRadius - 2) * px, mid);
  ctx.stroke();
  return canvasTexture(scene, 'turf', c);
}

/** Seat rows as alternating red/blue bands (one texture), cheap enough for a 9 000-seat bowl. */
function rowTexture(scene: Scene, rows: number) {
  const [c, ctx] = canvas(1, 4);
  for (const [y, color] of [[0, '#c62828'], [1, '#5a5e63'], [2, '#1e4fb4'], [3, '#5a5e63']] as const) {
    ctx.fillStyle = color;
    ctx.fillRect(0, y, 1, 1);
  }
  return canvasTexture(scene, 'rows', c, { nearest: true, mipmaps: false, repeat: [1, rows / 2] }); // one red + one blue row per texture period
}

/** 地面圓盤：u 沿 +X、v = 1 在 −Z（和方形地面同一套貼圖座標）。 */
export function groundDisc(r: number, segments: number): Geo {
  const g: Geo = { positions: [0, 0, 0], normals: [0, 1, 0], uvs: [0.5, 0.5], indices: [] };
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    g.positions.push(x, 0, z);
    g.normals!.push(0, 1, 0);
    g.uvs!.push(x / (2 * r) + 0.5, 0.5 - z / (2 * r));
    if (i > 0) g.indices.push(0, i + 1, i);
  }
  return g;
}

/** 以 Y 為軸的旋轉面（profile 為 [半徑, 高度]），u 繞一圈、v 沿 profile；`inward` 法向量朝軸。 */
function lathe(profile: readonly [number, number][], segments: number, inward: boolean): Geo {
  const g: Geo = { positions: [], normals: [], uvs: [], indices: [] };
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    profile.forEach(([r, y], j) => {
      g.positions.push(r * c, y, r * s);
      const [dr, dy] = j + 1 < profile.length ? [profile[j + 1]![0] - r, profile[j + 1]![1] - y] : [r - profile[j - 1]![0], y - profile[j - 1]![1]];
      const l = Math.hypot(dr, dy) || 1;
      const [nr, ny] = [dy / l, -dr / l].map((v) => (inward ? -v : v)) as [number, number];
      g.normals!.push(nr * c, ny, nr * s);
      g.uvs!.push(i / segments, j / (profile.length - 1));
    });
  }
  const n = profile.length;
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j + 1 < n; j++) {
      const a = i * n + j;
      const b = (i + 1) * n + j;
      if (inward) g.indices.push(a, a + 1, b, b, a + 1, b + 1);
      else g.indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return g;
}

/** 球冠（從頂點到極角 theta），法向量朝內（從裡面看）。 */
function sphereCapInside(radius: number, theta: number, segW: number, segH: number): Geo {
  const profile: [number, number][] = [];
  for (let j = 0; j <= segH; j++) {
    const t = (j / segH) * theta;
    profile.push([radius * Math.sin(t), radius * Math.cos(t)]);
  }
  return lathe(profile, segW, true);
}

function bowl(scene: Scene, root: TransformNode, out: ArenaBuild): void {
  const { flyRadius: r0, outerRadius: r1 } = DOME;
  const front = toMesh('dome-front', lathe([[r0, 0], [r0, FRONT_WALL]], 128, false), scene);
  front.material = lit(scene, 'dome-concrete', { color: '#6f7378', doubleSided: true });
  const rows = Math.round((r1 - r0) / ROW_DEPTH);
  const slope = toMesh('dome-stands', lathe([[r0, FRONT_WALL], [r1, STAND_TOP]], 128, true), scene);
  slope.material = lit(scene, 'dome-rows', { map: rowTexture(scene, rows), doubleSided: true });
  for (const m of [front, slope]) {
    m.parent = root;
    out.receivers.push(m);
  }
  out.casters.push(front);
}

function roof(scene: Scene, root: TransformNode): void {
  const h = DOME.roofHeight - DOME.edgeHeight;
  const sphere = (DOME.outerRadius ** 2 + h ** 2) / (2 * h);
  const theta = Math.asin(DOME.outerRadius / sphere);
  const shell = toMesh('dome-roof', sphereCapInside(sphere, theta, 96, 24), scene);
  // The lamps hang below the roof and shine down: a little self-light stands in for the bounce off the floor.
  shell.material = lit(scene, 'dome-roof', { color: '#d4d7db', emissive: '#6e7074' });
  shell.position.y = DOME.roofHeight - sphere;
  shell.parent = root;
  // 屋頂骨架：經線與緯線
  const lines: Vector3[][] = [];
  const R = sphere - 0.3;
  const y0 = DOME.roofHeight - sphere;
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    lines.push(Array.from({ length: 13 }, (_, j) => {
      const t = (j / 12) * theta;
      return new Vector3(R * Math.sin(t) * Math.cos(a), y0 + R * Math.cos(t), R * Math.sin(t) * Math.sin(a));
    }));
  }
  for (let j = 1; j <= 8; j++) {
    const t = (j / 8) * theta;
    lines.push(Array.from({ length: 65 }, (_, k) => {
      const a = (k / 64) * Math.PI * 2;
      return new Vector3(R * Math.sin(t) * Math.cos(a), y0 + R * Math.cos(t), R * Math.sin(t) * Math.sin(a));
    }));
  }
  const ribs = MeshBuilder.CreateLineSystem('dome-ribs', { lines }, scene);
  ribs.color = srgb('#8d939b');
  ribs.parent = root;
  const wall = MeshBuilder.CreateCylinder('dome-wall', { diameter: 2 * DOME.outerRadius, height: DOME.edgeHeight, tessellation: 96, cap: Mesh.NO_CAP, sideOrientation: Mesh.BACKSIDE }, scene);
  wall.material = lit(scene, 'dome-wall', { color: '#9a9da0' });
  wall.position.y = DOME.edgeHeight / 2;
  wall.parent = root;
  const boxes = DOME_LAMPS.map((p) => {
    const b = MeshBuilder.CreateBox('lamp', { width: 2, height: 0.3, depth: 2 }, scene);
    b.position.copyFrom(p);
    return b;
  });
  const lamps = Mesh.MergeMeshes(boxes, true, true)!;
  lamps.name = 'dome-lamps';
  lamps.material = flat(scene, 'dome-lamp', '#fffbe8');
  lamps.parent = root;
}

function landmark(scene: Scene, root: TransformNode, out: ArenaBuild): void {
  const frame = MeshBuilder.CreateBox('screen-frame', { width: 32, height: 13, depth: 0.6 }, scene);
  frame.material = lit(scene, 'screen-frame', { color: '#1b1d21' });
  frame.position.set(0, 11.5, SCREEN_Z - 0.4);
  const screen = MeshBuilder.CreatePlane('screen', { width: 30, height: 11, sideOrientation: Mesh.DOUBLESIDE }, scene);
  screen.material = flat(scene, 'screen', '#2f7de1');
  screen.position.set(0, 11.5, SCREEN_Z);
  const block = MeshBuilder.CreateBox('screen-block', { width: 10, height: 8, depth: 0.4 }, scene);
  block.material = lit(scene, 'screen-block', { color: '#ff7a1a' });
  block.position.set(-24, 9, SCREEN_Z + 1.5);
  for (const m of [frame, screen, block]) m.parent = root;
  out.casters.push(frame, block);
  out.receivers.push(frame, block);
}

/** Generic dome stadium (not modelled on any real venue), floor at y = 0, centred on the origin. */
export function buildDome(scene: Scene): ArenaBuild {
  const root = new TransformNode('dome', scene);
  const out: ArenaBuild = { root, casters: [], receivers: [] };
  const floor = toMesh('dome-floor', groundDisc(DOME.outerRadius, 128), scene);
  floor.material = lit(scene, 'dome-turf', { map: turfTexture(scene), roughness: 0.9 });
  floor.parent = root;
  out.receivers.push(floor);
  bowl(scene, root, out);
  roof(scene, root);
  landmark(scene, root, out);
  for (const d of DRUMS) {
    const drum = buildDrum(scene, d);
    drum.parent = root;
    out.casters.push(drum);
    out.receivers.push(drum);
  }
  return out;
}
