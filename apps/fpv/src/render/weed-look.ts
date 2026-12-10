import { PBRMaterial } from '@babylonjs/core';
import { hsl, lit, type Geo } from './bjs';
import { loadMaps, TEXTURES } from './texture-assets';
import { WEEDS, type WeedLook } from './weeds';

/** Parts of the Foliage 006 atlas (u0, v0, u1, v1; v up): four straight blades, four more, a bent and branching stem. */
const REGIONS: readonly [number, number, number, number][] = [[0, 0.52, 0.57, 1], [0, 0, 0.57, 0.5], [0.6, 0, 1, 0.5]];

/** Three upright cards crossed at 60°, each showing a different part of the atlas, both faces; normals up (shades like the ground). */
function cards(): Geo {
  const g: Geo = { positions: [], uvs: [], normals: [], indices: [] };
  const h = WEEDS.height * 1.2;
  REGIONS.forEach(([u0, v0, u1, v1], k) => {
    const w = (h * (u1 - u0)) / (v1 - v0);
    const a = (k * Math.PI) / 3;
    const [cx, cz] = [(Math.cos(a) * w) / 2, (Math.sin(a) * w) / 2];
    const front = [[-1, 0, u0, v0], [1, 0, u1, v0], [1, h, u1, v1], [-1, 0, u0, v0], [1, h, u1, v1], [-1, h, u0, v1]] as const;
    const quad = [...front, ...[...front].reverse()]; // both faces with the same up normal: a double-sided material would light the back as facing down
    for (const [s, y, u, v] of quad) {
      g.indices.push(g.positions.length / 3);
      g.positions.push(s * cx, y, s * cz);
      g.uvs!.push(u, v);
      g.normals!.push(0, 1, 0);
    }
  });
  return g;
}

/** Photo grass blades (Foliage 006, cut out by its opacity map), lightly tinted per clump; hidden until the images load. */
export function bladeWeeds(): WeedLook {
  return {
    build: (scene) => {
      const material = lit(scene, 'weed-blades', { roughness: 0.9 });
      material.alpha = 0; // 圖片到之前先不畫
      material.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      loadMaps(scene, TEXTURES.blades.color, [TEXTURES.blades.opacity], (color, opacity) => {
        opacity!.getAlphaFromRGB = true;
        material.albedoTexture = color;
        material.opacityTexture = opacity!;
        material.alpha = 1;
        material.alphaCutOff = 0.5;
        material.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
      });
      return { geometry: cards(), material, keepWinding: true };
    },
    tint: (rand) => hsl((70 + rand() * 50) / 360, 0.15 + rand() * 0.25, 0.72 + rand() * 0.2).toLinearSpace(),
  };
}
