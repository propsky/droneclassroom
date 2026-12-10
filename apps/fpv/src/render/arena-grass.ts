import * as THREE from 'three';
import { BALLOONS, CROSS_TREES, FIELD_HALF, FIELD_TREES, GRASS_START, randomGreen, seeded, TREE_HEIGHT_RANGE, type Tree } from '../physics/obstacles';
import { buildFigure8 } from './figure8-mesh';
import { buildBalloon } from './obstacle-meshes';
import { buildTrees } from './tree-meshes';
import { padTexture } from './textures';
import { groundMaterial, paintGround } from './grass-material';

export const GRASS = { flyable: 2 * FIELD_HALF, ground: 1600, pad: 2 } as const;

/** Far ring of trees outside the flyable area (scenery only, no collision), for depth cues. */
function farTrees(): THREE.Group {
  const count = 180;
  const rand = seeded(11);
  const look = seeded(12); // height and colour, apart from the layout
  const [lo, hi] = TREE_HEIGHT_RANGE;
  const ring: Tree[] = Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2 + rand() * 0.05;
    const r = 2 * (140 + rand() * 120); // 280–520 m, outside the 400 m field
    const s = 0.7 + rand() * 0.8;
    const height = 9 * s * (lo + look() * (hi - lo));
    return { x: Math.cos(angle) * r, z: Math.sin(angle) * r, height, canopy: 2.5 * s, color: randomGreen(look) };
  });
  const group = buildTrees(ring);
  group.traverse((o) => { o.userData.shadow = 'receive'; }); // far outside the sun's shadow area
  return group;
}

function boundary(): THREE.Group {
  const group = new THREE.Group();
  const h = GRASS.flyable / 2;
  const pts = [[-h, -h], [h, -h], [h, h], [-h, h]].map(([x, z]) => new THREE.Vector3(x, 0.03, z));
  group.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#ffffff' })));
  const poleMat = new THREE.MeshLambertMaterial({ color: '#ff7a1a' });
  for (const p of pts) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 4), poleMat);
    pole.position.set(p.x, 2, p.z);
    group.add(pole);
  }
  return group;
}

/** Open grass field: 400 × 400 m flyable; a cross of coloured conifers in the middle, scattered conifers and broadleaf trees of random height and green, balloons (weeds: `WeedField`, they follow the craft). */
export function buildGrass(): THREE.Group {
  const group = new THREE.Group();
  const groundMat = groundMaterial();
  const ground = new THREE.Mesh(paintGround(new THREE.PlaneGeometry(GRASS.ground, GRASS.ground, 64, 64).rotateX(-Math.PI / 2)), groundMat);
  const pad = new THREE.Mesh(
    new THREE.PlaneGeometry(GRASS.pad, GRASS.pad),
    new THREE.MeshLambertMaterial({ map: padTexture() }),
  );
  pad.rotation.x = -Math.PI / 2;
  pad.position.set(GRASS_START.x, 0.01, GRASS_START.z);
  group.add(ground, pad, boundary(), farTrees(), buildFigure8(groundMat), buildTrees(CROSS_TREES, () => 'conifer'), buildTrees(FIELD_TREES, undefined, 'leafy'), ...BALLOONS.map(buildBalloon));
  return group;
}
