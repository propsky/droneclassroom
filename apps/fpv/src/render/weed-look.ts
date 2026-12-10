import * as THREE from 'three';
import { loadMaps, TEXTURES } from './texture-assets';
import { WEEDS, type WeedLook } from './weeds';

/** Parts of the Foliage 006 atlas (u0, v0, u1, v1; v up): four straight blades, four more, a bent and branching stem. */
const REGIONS: readonly [number, number, number, number][] = [[0, 0.52, 0.57, 1], [0, 0, 0.57, 0.5], [0.6, 0, 1, 0.5]];

/** Three upright cards crossed at 60°, each showing a different part of the atlas, both faces; normals up (shades like the ground). */
function cards(): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const h = WEEDS.height * 1.2;
  REGIONS.forEach(([u0, v0, u1, v1], k) => {
    const w = (h * (u1 - u0)) / (v1 - v0);
    const a = (k * Math.PI) / 3;
    const [cx, cz] = [(Math.cos(a) * w) / 2, (Math.sin(a) * w) / 2];
    const corner = (s: number, y: number) => [s * cx, y, s * cz];
    const front = [[-1, 0, u0, v0], [1, 0, u1, v0], [1, h, u1, v1], [-1, 0, u0, v0], [1, h, u1, v1], [-1, h, u0, v1]] as const;
    const quad = [...front, ...[...front].reverse()]; // both faces with the same up normal: a double-sided material would light the back as facing down
    for (const [s, y, u, v] of quad) {
      pos.push(...corner(s, y));
      uv.push(u, v);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: pos.length / 3 }, () => [0, 1, 0]).flat(), 3));
  return g;
}

/** Photo grass blades (Foliage 006, cut out by its opacity map), lightly tinted per clump; hidden until the images load. */
export function bladeWeeds(): WeedLook {
  const material = new THREE.MeshLambertMaterial({ alphaTest: 0.5, visible: false }); // the cards carry both faces
  loadMaps(TEXTURES.blades.color, [TEXTURES.blades.opacity], (color, opacity) => {
    material.map = color;
    material.alphaMap = opacity!;
    material.visible = true;
    material.needsUpdate = true;
  });
  return {
    geometry: cards(),
    material,
    tint: (rand, out) => out.setHSL((70 + rand() * 50) / 360, 0.15 + rand() * 0.25, 0.72 + rand() * 0.2, THREE.SRGBColorSpace),
  };
}
