import * as THREE from 'three';
import { grassTexture } from './textures';
import { loadMaps, TEXTURES } from './texture-assets';

export const GROUND_TILE = 3; // m of ground per repeat of the grass texture

/**
 * Large colour patches (tens of metres) over the field and the hill, so the texture's repeat does not
 * show: brightness about 0.82–1.08, drier (yellower) in places. Same at the same spot on both meshes.
 */
export function groundShade(x: number, z: number): [number, number, number] {
  const a = Math.sin(x * 0.031 + 1.3) * Math.sin(z * 0.027 + 0.4);
  const b = Math.sin((x + z) * 0.0113 + 2.1) * Math.cos((x - z) * 0.017);
  const c = Math.sin(x * 0.083 + z * 0.061);
  const light = 0.95 + 0.08 * a + 0.05 * c;
  const dry = 0.5 + 0.5 * b; // 0 lush … 1 dry
  return [light * (1 + 0.06 * dry), light, light * (1 - 0.12 * dry)];
}

/** Gives a ground geometry (world coordinates, y up) texture coordinates in world metres and the patch colours. */
export function paintGround(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const uv: number[] = [];
  const color: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const [x, z] = [pos.getX(i), pos.getZ(i)];
    uv.push(x / GROUND_TILE, -z / GROUND_TILE);
    color.push(...groundShade(x, z));
  }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  return g;
}

/** The field's ground (flat field and hill share it): photo grass with its normal map once loaded, the drawn grass until then. */
export function groundMaterial(): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ map: grassTexture(1), vertexColors: true, side: THREE.DoubleSide });
  loadMaps(TEXTURES.grass.color, [TEXTURES.grass.normal], (color, normal) => {
    for (const t of [color, normal!]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    mat.map = color;
    mat.normalMap = normal!;
    mat.needsUpdate = true;
  });
  return mat;
}
