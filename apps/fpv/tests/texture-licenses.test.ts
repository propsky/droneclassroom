import { describe, expect, it } from 'vitest';
import license from '../public/textures/LICENSE.txt?raw';
import { TEXTURES } from '../src/render/texture-assets';

/** Every file in public/textures (paths like "/public/textures/x.jpg"). */
const FILES = Object.keys(import.meta.glob('/public/textures/*', { query: '?url', eager: true }));
const shipped = FILES.map((p) => p.split('/').pop()!).filter((f) => f !== 'LICENSE.txt');

describe('textures', () => {
  it('every image shipped has its source and licence written down', () => {
    expect(license).toContain('CC0');
    expect(shipped.length).toBeGreaterThan(0);
    for (const f of shipped) expect(license).toContain(f);
  });

  it('every texture the code uses exists', () => {
    for (const maps of Object.values(TEXTURES)) for (const path of Object.values(maps)) expect(shipped).toContain(path.split('/').pop());
  });
});
