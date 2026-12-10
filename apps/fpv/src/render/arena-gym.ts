import * as THREE from 'three';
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

function wall(w: number, h: number, mat: THREE.Material, pos: THREE.Vector3, rotY: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.position.copy(pos);
  mesh.rotation.y = rotY;
  return mesh;
}

function stands(): THREE.Group {
  const group = new THREE.Group();
  const halfW = GYM.width / 2;
  const seatsPerRow = Math.floor((GYM.length - 4) / SEAT_PITCH);
  const count = 2 * TIER_BASE.length * ROWS_PER_TIER * seatsPerRow;
  const seats = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.45, 0.45, 0.45),
    new THREE.MeshLambertMaterial(),
    count,
  );
  const m = new THREE.Matrix4();
  const red = new THREE.Color('#c62828');
  const blue = new THREE.Color('#1e4fb4');
  const stepMat = new THREE.MeshLambertMaterial({ color: '#6f7378' });
  let i = 0;
  for (const side of [-1, 1]) {
    for (const base of TIER_BASE) {
      for (let row = 0; row < ROWS_PER_TIER; row++) {
        const x = side * (halfW - GYM.standDepth + 0.4 + row * ROW_DEPTH);
        const top = base + (row + 1) * ROW_RISE;
        const step = new THREE.Mesh(new THREE.BoxGeometry(ROW_DEPTH, top, GYM.length), stepMat);
        step.position.set(x, top / 2, 0);
        group.add(step);
        for (let s = 0; s < seatsPerRow; s++) {
          m.makeTranslation(x, top + 0.225, -GYM.length / 2 + 2 + s * SEAT_PITCH);
          seats.setMatrixAt(i, m);
          seats.setColorAt(i, row % 2 ? blue : red);
          i++;
        }
      }
      if (base > 0) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1, GYM.length), stepMat);
        rail.position.set(side * (halfW - GYM.standDepth + 0.05), base + 0.5, 0);
        group.add(rail);
      }
    }
  }
  group.add(seats);
  return group;
}

function landmark(): THREE.Group {
  // Far short wall (z = −length/2): a large door plus one solid colour block for orientation.
  const group = new THREE.Group();
  const z = -GYM.length / 2 + 0.05;
  const door = new THREE.Mesh(new THREE.BoxGeometry(8, 6, 0.1), new THREE.MeshLambertMaterial({ color: '#5a3a22' }));
  door.position.set(0, 3, z);
  const split = new THREE.Mesh(new THREE.BoxGeometry(0.15, 6, 0.12), new THREE.MeshLambertMaterial({ color: '#2a1a10' }));
  split.position.set(0, 3, z + 0.02);
  const block = new THREE.Mesh(new THREE.BoxGeometry(10, 7, 0.1), new THREE.MeshLambertMaterial({ color: '#ff7a1a' }));
  block.position.set(-13, 6.5, z);
  group.add(door, split, block);
  return group;
}

function ceiling(): THREE.Group {
  const group = new THREE.Group();
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(GYM.width, GYM.length),
    new THREE.MeshLambertMaterial({ color: '#c9ccd1' }),
  );
  plane.rotation.x = Math.PI / 2; // faces down
  plane.userData.shadow = 'none'; // above every lamp: nothing to cast or receive
  plane.position.y = GYM.height;
  group.add(plane);
  const lampMat = new THREE.MeshBasicMaterial({ color: '#fffbe8' });
  for (let x = -15; x <= 15; x += 10) {
    for (let z = -40; z <= 40; z += 10) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.1, 1.2), lampMat);
      lamp.position.set(x, GYM.height - 0.06, z);
      group.add(lamp);
    }
  }
  return group;
}

/** Indoor gym, built around the origin with the floor at y = 0. */
export function buildGym(): THREE.Group {
  const group = new THREE.Group();
  const { width: w, length: l, height: h } = GYM;
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(w, l),
    new THREE.MeshLambertMaterial({ map: floorTexture(w, l, GYM.grid) }),
  );
  floor.rotation.x = -Math.PI / 2;
  group.add(floor);
  const stripes = new THREE.MeshLambertMaterial({ map: stripeTexture(h) });
  group.add(
    wall(l, h, stripes, new THREE.Vector3(-w / 2, h / 2, 0), Math.PI / 2),
    wall(l, h, stripes, new THREE.Vector3(w / 2, h / 2, 0), -Math.PI / 2),
    wall(w, h, stripes, new THREE.Vector3(0, h / 2, -l / 2), 0),
    wall(w, h, stripes, new THREE.Vector3(0, h / 2, l / 2), Math.PI),
  );
  group.add(stands(), landmark(), ceiling());
  return group;
}
