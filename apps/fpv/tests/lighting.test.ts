import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ArenaLighting } from '../src/render/lighting';

const casting = (l: ArenaLighting) => {
  let n = 0;
  l.group.traverse((o) => { if (o instanceof THREE.Light && o.castShadow) n++; });
  return n;
};

describe('arena lighting shadow switch', () => {
  it('turning shadows off leaves no light casting; on again restores gym 6 + dome 4 + sun', () => {
    const l = new ArenaLighting();
    expect(casting(l)).toBe(11);
    l.setShadows(false);
    expect(casting(l)).toBe(0);
    l.setShadows(true);
    expect(casting(l)).toBe(11);
  });
});
