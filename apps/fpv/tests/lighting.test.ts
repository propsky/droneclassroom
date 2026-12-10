import { describe, expect, it } from 'vitest';
import { NullEngine, Scene } from '@babylonjs/core';
import { ArenaLighting } from '../src/render/lighting';

const casting = (l: ArenaLighting) => l.shadowLights.filter((x) => x.shadowEnabled && x.getShadowGenerator()).length;

describe('arena lighting shadow switch', () => {
  it('turning shadows off leaves no light casting; on again restores gym 6 + dome 4 + sun', () => {
    const scene = new Scene(new NullEngine());
    const l = new ArenaLighting(scene);
    expect(casting(l)).toBe(11);
    l.setShadows(false);
    expect(casting(l)).toBe(0);
    l.setShadows(true);
    expect(casting(l)).toBe(11);
    scene.getEngine().dispose();
  });
});
