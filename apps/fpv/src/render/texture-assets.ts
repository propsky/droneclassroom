import { Texture, type Scene } from '@babylonjs/core';

/** Image files in `public/textures` (CC0, sources in its LICENSE.txt), relative to the page so any sub-path works. */
export const TEXTURES = {
  grass: { color: 'textures/grass005-color.jpg', normal: 'textures/grass005-normal.jpg' },
  blades: { color: 'textures/foliage006-color.jpg', opacity: 'textures/foliage006-opacity.jpg' },
  oak: { color: 'textures/leafset016-color.jpg', opacity: 'textures/leafset016-opacity.jpg' },
  spruce: { color: 'textures/leafset019-color.jpg', opacity: 'textures/leafset019-opacity.jpg' },
} as const;

/** CREAFLY：V1 的 HDRI 天空（Poly Haven，CC0）。正式站與 V1 同源，放在 /assets/env；開發時由 vite 代理到 :5173。 */
export const SKY_HDR = '../assets/env/pretoria_gardens_1k.hdr';

function load(scene: Scene, url: string): Promise<Texture> {
  return new Promise((resolve, reject) => {
    const tex: Texture = new Texture(url, scene, { noMipmap: false, invertY: true, onLoad: () => resolve(tex), onError: (m) => reject(new Error(`${url}: ${m ?? 'load failed'}`)) });
  });
}

/**
 * Loads `color` (sRGB) and the other maps (linear), then hands them over together. Until then (and if an
 * image fails, which is reported) the caller keeps its drawn fallback.
 */
export function loadMaps(scene: Scene, color: string, others: readonly string[], use: (color: Texture, ...others: Texture[]) => void): void {
  Promise.all([color, ...others].map((url) => load(scene, url)))
    .then(([c, ...rest]) => {
      for (const t of rest) t.gammaSpace = false;
      for (const t of [c!, ...rest]) t.anisotropicFilteringLevel = 8;
      use(c!, ...rest);
    })
    .catch((e: unknown) => console.error(`Texture ${color} (or its maps) failed to load; the drawn look stays.`, e));
}
