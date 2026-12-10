import * as THREE from 'three';
import { DOME, domeRoof } from '../physics/arena';
import { DRUMS } from '../physics/obstacles';
import { buildDrum } from './obstacle-meshes';

const STAND_TOP = 22; // m, top row of the seating bowl [GUESS]
const FRONT_WALL = 1.2; // m, wall in front of the first row
const ROW_DEPTH = 1.1;
const SCREEN_Z = -(DOME.flyRadius + 3); // big screen at the −Z end: direction landmark

/** 36 roof lamps spread over the roof: 12 on a 25 m ring and 24 on a 55 m ring, 1.5 m under the roof. */
export const DOME_LAMPS: readonly THREE.Vector3[] = ([[25, 12], [55, 24]] as const).flatMap(([radius, count]) =>
  Array.from({ length: count }, (_, k) => {
    const a = (k / count) * Math.PI * 2;
    return new THREE.Vector3(Math.sin(a) * radius, domeRoof(DOME, radius) - 1.5, Math.cos(a) * radius);
  }));

/** Artificial turf: 5 m mowing stripes (motion cue), boundary and centre circle. */
function turfTexture(): THREE.CanvasTexture {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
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
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Seat rows as alternating red/blue bands (one texture), cheap enough for a 9 000-seat bowl. */
function rowTexture(rows: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1;
  c.height = 4;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  for (const [y, color] of [[0, '#c62828'], [1, '#5a5e63'], [2, '#1e4fb4'], [3, '#5a5e63']] as const) {
    ctx.fillStyle = color;
    ctx.fillRect(0, y, 1, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, rows / 2); // one red + one blue row per texture period
  return tex;
}

function bowl(): THREE.Group {
  const { flyRadius: r0, outerRadius: r1 } = DOME;
  const concrete = new THREE.MeshLambertMaterial({ color: '#6f7378', side: THREE.DoubleSide });
  const front = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(r0, 0), new THREE.Vector2(r0, FRONT_WALL)], 128), concrete);
  const rows = Math.round((r1 - r0) / ROW_DEPTH);
  const slope = new THREE.Mesh(
    new THREE.LatheGeometry([new THREE.Vector2(r0, FRONT_WALL), new THREE.Vector2(r1, STAND_TOP)], 128),
    new THREE.MeshLambertMaterial({ map: rowTexture(rows), side: THREE.DoubleSide }),
  );
  return new THREE.Group().add(front, slope);
}

function roof(): THREE.Group {
  const group = new THREE.Group();
  const h = DOME.roofHeight - DOME.edgeHeight;
  const sphere = (DOME.outerRadius ** 2 + h ** 2) / (2 * h);
  const theta = Math.asin(DOME.outerRadius / sphere);
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(sphere, 96, 24, 0, Math.PI * 2, 0, theta),
    // The lamps hang below the roof and shine down: a little self-light stands in for the bounce off the floor.
    new THREE.MeshLambertMaterial({ color: '#d4d7db', emissive: '#6e7074', side: THREE.BackSide }),
  );
  shell.userData.shadow = 'none';
  const ribs = new THREE.Mesh(
    new THREE.SphereGeometry(sphere - 0.3, 24, 8, 0, Math.PI * 2, 0, theta),
    new THREE.MeshBasicMaterial({ color: '#8d939b', wireframe: true }),
  );
  shell.position.y = ribs.position.y = DOME.roofHeight - sphere;
  const wall = new THREE.Mesh(
    new THREE.CylinderGeometry(DOME.outerRadius, DOME.outerRadius, DOME.edgeHeight, 96, 1, true),
    new THREE.MeshLambertMaterial({ color: '#9a9da0', side: THREE.BackSide }),
  );
  wall.position.y = DOME.edgeHeight / 2;
  group.add(shell, ribs, wall);
  const lamp = new THREE.MeshBasicMaterial({ color: '#fffbe8' });
  for (const p of DOME_LAMPS) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(2, 0.3, 2), lamp);
    box.position.copy(p);
    group.add(box);
  }
  return group;
}

function landmark(): THREE.Group {
  const group = new THREE.Group();
  const frame = new THREE.Mesh(new THREE.BoxGeometry(32, 13, 0.6), new THREE.MeshLambertMaterial({ color: '#1b1d21' }));
  frame.position.set(0, 11.5, SCREEN_Z - 0.4);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(30, 11), new THREE.MeshBasicMaterial({ color: '#2f7de1' }));
  screen.position.set(0, 11.5, SCREEN_Z);
  const block = new THREE.Mesh(new THREE.BoxGeometry(10, 8, 0.4), new THREE.MeshLambertMaterial({ color: '#ff7a1a' }));
  block.position.set(-24, 9, SCREEN_Z + 1.5);
  group.add(frame, screen, block);
  return group;
}

/** Generic dome stadium (not modelled on any real venue), floor at y = 0, centred on the origin. */
export function buildDome(): THREE.Group {
  const group = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.CircleGeometry(DOME.outerRadius, 128), new THREE.MeshLambertMaterial({ map: turfTexture() }));
  floor.rotation.x = -Math.PI / 2;
  group.add(floor, bowl(), roof(), landmark(), ...DRUMS.map(buildDrum));
  return group;
}
