import { Color3, Matrix, Mesh, MeshBuilder, TransformNode, type AbstractMesh, type Scene } from '@babylonjs/core';
import { flat, groundQuad, lit, toMesh, wallQuad } from './bjs';
import { floorTexture, stripeTexture } from './textures';

export const GYM = {
  width: 50, // X
  length: 100, // Z
  height: 15,
  grid: 5,
  standDepth: 3.5, // seating along both long walls; their front face is the collision wall
} as const;

const ROWS_PER_TIER = 4;
const ROW_RISE = 0.45;
const ROW_DEPTH = 0.75;
const TIER_BASE = [0, 5]; // 1F and 2F seating heights, m
const SEAT_PITCH = 0.6;

/** 場地建好後要交給燈光的：投影的網格、只接收陰影的網格。 */
export interface ArenaBuild {
  root: TransformNode;
  casters: AbstractMesh[];
  receivers: AbstractMesh[];
}

function stands(scene: Scene, root: TransformNode, out: ArenaBuild): void {
  const halfW = GYM.width / 2;
  const seatsPerRow = Math.floor((GYM.length - 4) / SEAT_PITCH);
  const stepMat = lit(scene, 'gym-step', { color: '#6f7378' });
  const steps: Mesh[] = [];
  const matrices: number[] = [];
  const colors: number[] = [];
  const red = Color3.FromHexString('#c62828').toLinearSpace();
  const blue = Color3.FromHexString('#1e4fb4').toLinearSpace();
  for (const side of [-1, 1]) {
    for (const base of TIER_BASE) {
      for (let row = 0; row < ROWS_PER_TIER; row++) {
        const x = side * (halfW - GYM.standDepth + 0.4 + row * ROW_DEPTH);
        const top = base + (row + 1) * ROW_RISE;
        const step = MeshBuilder.CreateBox('step', { width: ROW_DEPTH, height: top, depth: GYM.length }, scene);
        step.position.set(x, top / 2, 0);
        steps.push(step);
        const c = row % 2 ? blue : red;
        for (let s = 0; s < seatsPerRow; s++) {
          matrices.push(...Matrix.Translation(x, top + 0.225, -GYM.length / 2 + 2 + s * SEAT_PITCH).asArray());
          colors.push(c.r, c.g, c.b, 1);
        }
      }
      if (base > 0) {
        const rail = MeshBuilder.CreateBox('rail', { width: 0.1, height: 1, depth: GYM.length }, scene);
        rail.position.set(side * (halfW - GYM.standDepth + 0.05), base + 0.5, 0);
        steps.push(rail);
      }
    }
  }
  const stepMesh = Mesh.MergeMeshes(steps, true, true)!;
  stepMesh.name = 'gym-stands';
  stepMesh.material = stepMat;
  stepMesh.parent = root;
  const seats = MeshBuilder.CreateBox('gym-seats', { size: 0.45 }, scene);
  seats.material = lit(scene, 'gym-seat', { roughness: 0.7 });
  seats.thinInstanceSetBuffer('matrix', new Float32Array(matrices), 16, true);
  seats.thinInstanceSetBuffer('color', new Float32Array(colors), 4, true);
  seats.parent = root;
  out.casters.push(stepMesh);
  out.receivers.push(stepMesh, seats);
}

function landmark(scene: Scene, root: TransformNode, out: ArenaBuild): void {
  // Far short wall (z = −length/2): a large door plus one solid colour block for orientation.
  const z = -GYM.length / 2 + 0.05;
  const part = (n: string, w: number, h: number, d: number, color: string, x: number, y: number, zz: number) => {
    const m = MeshBuilder.CreateBox(n, { width: w, height: h, depth: d }, scene);
    m.material = lit(scene, n, { color });
    m.position.set(x, y, zz);
    m.parent = root;
    out.receivers.push(m);
    return m;
  };
  part('gym-door', 8, 6, 0.1, '#5a3a22', 0, 3, z);
  part('gym-door-split', 0.15, 6, 0.12, '#2a1a10', 0, 3, z + 0.02);
  part('gym-block', 10, 7, 0.1, '#ff7a1a', -13, 6.5, z);
}

function ceiling(scene: Scene, root: TransformNode): void {
  const plane = toMesh('gym-ceiling', groundQuad(GYM.width, GYM.length), scene);
  plane.rotation.x = Math.PI; // faces down
  plane.position.y = GYM.height;
  plane.material = lit(scene, 'gym-ceiling', { color: '#c9ccd1' });
  plane.parent = root;
  const lamps: Mesh[] = [];
  for (let x = -15; x <= 15; x += 10) {
    for (let z = -40; z <= 40; z += 10) {
      const lamp = MeshBuilder.CreateBox('lamp', { width: 1.2, height: 0.1, depth: 1.2 }, scene);
      lamp.position.set(x, GYM.height - 0.06, z);
      lamps.push(lamp);
    }
  }
  const all = Mesh.MergeMeshes(lamps, true, true)!;
  all.name = 'gym-lamps';
  all.material = flat(scene, 'gym-lamp', '#fffbe8');
  all.parent = root;
}

/** Indoor gym, built around the origin with the floor at y = 0. */
export function buildGym(scene: Scene): ArenaBuild {
  const root = new TransformNode('gym', scene);
  const out: ArenaBuild = { root, casters: [], receivers: [] };
  const { width: w, length: l, height: h } = GYM;
  const floor = toMesh('gym-floor', groundQuad(w, l), scene);
  floor.material = lit(scene, 'gym-floor', { map: floorTexture(scene, w, l, GYM.grid), roughness: 0.55 });
  floor.parent = root;
  out.receivers.push(floor);
  const stripes = lit(scene, 'gym-wall', { map: stripeTexture(scene, h) });
  const wall = (n: string, ww: number, x: number, z: number, rotY: number) => {
    const m = toMesh(n, wallQuad(ww, h), scene);
    m.position.set(x, h / 2, z);
    m.rotation.y = rotY;
    m.material = stripes;
    m.parent = root;
    out.receivers.push(m);
  };
  wall('gym-wall-w', l, -w / 2, 0, Math.PI / 2);
  wall('gym-wall-e', l, w / 2, 0, -Math.PI / 2);
  wall('gym-wall-n', w, 0, -l / 2, 0);
  wall('gym-wall-s', w, 0, l / 2, Math.PI);
  stands(scene, root, out);
  landmark(scene, root, out);
  ceiling(scene, root);
  return out;
}
