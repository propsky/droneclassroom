import { Texture, type PBRMaterial, type Scene } from '@babylonjs/core';
import { lit, type Geo } from './bjs';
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
export function paintGround(g: Geo): Geo {
  g.uvs = [];
  g.colors = [];
  for (let i = 0; i < g.positions.length; i += 3) {
    const [x, z] = [g.positions[i]!, g.positions[i + 2]!];
    g.uvs.push(x / GROUND_TILE, -z / GROUND_TILE);
    g.colors.push(...groundShade(x, z), 1);
  }
  return g;
}

/** The field's ground (flat field and hill share it): photo grass with its normal map once loaded, the drawn grass until then. */
export function groundMaterial(scene: Scene): PBRMaterial {
  const mat = lit(scene, 'ground', { map: grassTexture(scene, 1), roughness: 0.95, doubleSided: true });
  loadMaps(scene, TEXTURES.grass.color, [TEXTURES.grass.normal], (color, normal) => {
    for (const t of [color, normal!]) t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
    mat.albedoTexture = color;
    mat.bumpTexture = normal!;
    mat.invertNormalMapY = true; // ambientCG 的 GL 法線圖（+Y 綠色朝上），Babylon 預設是 DirectX 慣例
  });
  return mat;
}
