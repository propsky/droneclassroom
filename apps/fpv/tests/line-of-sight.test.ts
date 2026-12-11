import { describe, expect, it } from 'vitest';
import { vec3 } from '../src/math/vec3';
import { lineBlocked } from '../src/physics/line-of-sight';
import { CROSS_TREES, GRASS_OBSTACLES } from '../src/physics/obstacles';

describe('CREAFLY：外部視角被樹擋住', () => {
  const grey = CROSS_TREES[0]!; // 場地中央的灰樹
  it('隔著樹冠看無人機：擋住；從旁邊看：沒擋', () => {
    expect(lineBlocked(vec3(grey.x, 6, grey.z + 10), vec3(grey.x, 6, grey.z - 10), GRASS_OBSTACLES)).toBe(true);
    expect(lineBlocked(vec3(grey.x + 15, 6, grey.z + 10), vec3(grey.x + 15, 6, grey.z - 10), GRASS_OBSTACLES)).toBe(false);
  });
  it('樹幹也算；兩端貼著的不算', () => {
    expect(lineBlocked(vec3(grey.x - 5, 0.5, grey.z), vec3(grey.x + 5, 0.5, grey.z), GRASS_OBSTACLES)).toBe(true);
    expect(lineBlocked(vec3(grey.x, 0.5, grey.z + 0.3), vec3(grey.x, 0.5, grey.z + 0.6), GRASS_OBSTACLES)).toBe(false);
  });
  it('空曠處（起飛點往前看）沒擋', () => {
    expect(lineBlocked(vec3(15, 2, 50), vec3(15, 1, 45), GRASS_OBSTACLES)).toBe(false);
  });
});
