import * as THREE from 'three';

/** Image files in `public/textures` (CC0, sources in its LICENSE.txt), relative to the page so any sub-path works. */
export const TEXTURES = {
  grass: { color: 'textures/grass005-color.jpg', normal: 'textures/grass005-normal.jpg' },
  blades: { color: 'textures/foliage006-color.jpg', opacity: 'textures/foliage006-opacity.jpg' },
  oak: { color: 'textures/leafset016-color.jpg', opacity: 'textures/leafset016-opacity.jpg' },
  spruce: { color: 'textures/leafset019-color.jpg', opacity: 'textures/leafset019-opacity.jpg' },
} as const;

const loader = new THREE.TextureLoader();

/**
 * Loads `color` (sRGB) and the other maps (linear), then hands them over together. Until then (and if an
 * image fails, which is reported) the caller keeps its drawn fallback.
 */
export function loadMaps(color: string, others: readonly string[], use: (color: THREE.Texture, ...others: THREE.Texture[]) => void): void {
  Promise.all([color, ...others].map((url) => loader.loadAsync(url)))
    .then(([c, ...rest]) => {
      c!.colorSpace = THREE.SRGBColorSpace;
      for (const t of [c!, ...rest]) t.anisotropy = 8;
      use(c!, ...rest);
    })
    .catch((e: unknown) => console.error(`Texture ${color} (or its maps) failed to load; the drawn look stays.`, e));
}
