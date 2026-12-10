import { MeshBuilder, TransformNode, Vector3, type AbstractMesh, type Scene } from '@babylonjs/core';
import { BALLOONS, CROSS_TREES, FIELD_HALF, FIELD_TREES, GRASS_START, randomGreen, seeded, TREE_HEIGHT_RANGE, type Tree } from '../physics/obstacles';
import { groundQuad, lit, srgb, toMesh } from './bjs';
import type { ArenaBuild } from './arena-gym';
import { buildFigure8 } from './figure8-mesh';
import { groundMaterial, paintGround } from './grass-material';
import { buildBalloon } from './obstacle-meshes';
import { padTexture } from './textures';
import { buildTrees } from './tree-meshes';

export const GRASS = { flyable: 2 * FIELD_HALF, ground: 1600, pad: 2 } as const;

/** Far ring of trees outside the flyable area (scenery only, no collision), for depth cues. */
function farTrees(): Tree[] {
  const count = 180;
  const rand = seeded(11);
  const look = seeded(12); // height and colour, apart from the layout
  const [lo, hi] = TREE_HEIGHT_RANGE;
  return Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2 + rand() * 0.05;
    const r = 2 * (140 + rand() * 120); // 280–520 m, outside the 400 m field
    const s = 0.7 + rand() * 0.8;
    const height = 9 * s * (lo + look() * (hi - lo));
    return { x: Math.cos(angle) * r, z: Math.sin(angle) * r, height, canopy: 2.5 * s, color: randomGreen(look) };
  });
}

function boundary(scene: Scene, root: TransformNode): AbstractMesh[] {
  const h = GRASS.flyable / 2;
  const pts = [[-h, -h], [h, -h], [h, h], [-h, h], [-h, -h]].map(([x, z]) => new Vector3(x, 0.03, z));
  const line = MeshBuilder.CreateLines('boundary', { points: pts }, scene);
  line.color = srgb('#ffffff');
  line.parent = root;
  const poleMat = lit(scene, 'pole', { color: '#ff7a1a' });
  const poles = pts.slice(0, 4).map((p) => {
    const pole = MeshBuilder.CreateCylinder('pole', { diameter: 0.3, height: 4 }, scene);
    pole.position.set(p.x, 2, p.z);
    pole.material = poleMat;
    pole.parent = root;
    return pole;
  });
  return poles;
}

/** Open grass field: 400 × 400 m flyable; a cross of coloured conifers in the middle, scattered conifers and broadleaf trees of random height and green, balloons (weeds: `WeedField`, they follow the craft). */
export function buildGrass(scene: Scene): ArenaBuild {
  const root = new TransformNode('grass', scene);
  const out: ArenaBuild = { root, casters: [], receivers: [] };
  const groundMat = groundMaterial(scene);
  const ground = toMesh('ground', paintGround(groundQuad(GRASS.ground, GRASS.ground, 64)), scene);
  ground.material = groundMat;
  ground.parent = root;
  const pad = toMesh('pad', groundQuad(GRASS.pad, GRASS.pad), scene);
  pad.material = lit(scene, 'pad', { map: padTexture(scene), roughness: 0.7 });
  pad.position.set(GRASS_START.x, 0.01, GRASS_START.z);
  pad.parent = root;
  out.receivers.push(ground, pad);
  out.casters.push(...boundary(scene, root));

  const far = buildTrees(scene, farTrees());
  far.root.parent = root; // far outside the sun's shadow area: no casting
  const f8 = buildFigure8(scene, groundMat);
  f8.root.parent = root;
  out.casters.push(...f8.casters);
  out.receivers.push(...f8.receivers);
  for (const set of [buildTrees(scene, CROSS_TREES, () => 'conifer'), buildTrees(scene, FIELD_TREES, undefined, 'leafy')]) {
    set.root.parent = root;
    out.casters.push(...set.meshes);
    out.receivers.push(...set.meshes);
  }
  for (const b of BALLOONS) {
    const balloon = buildBalloon(scene, b);
    balloon.root.parent = root;
    out.casters.push(...balloon.meshes);
    out.receivers.push(...balloon.meshes);
  }
  return out;
}
