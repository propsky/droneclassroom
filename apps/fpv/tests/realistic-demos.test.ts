import { describe, expect, it } from 'vitest';
import { DEFAULT_DRONE } from '../src/config/drone';
import { ARENAS } from '../src/physics/arena';
import { QUAD } from '../src/physics/quad';
import { FLYABLE } from '../src/skills/catalog';
import { TEACHING_DEMO_ONLY } from '../src/skills/realistic';
import type { Side } from '../src/skills/types';
import { FC } from './helpers';

// CREAFLY：擬真模式的示範是示範駕駛用擬真模型重飛的。清單（TEACHING_DEMO_ONLY）上的招式示範退回原作模型；
// 這裡確認清單剛好就是「擬真模型飛不過」的那些：改了物理或示範腳本，這個測試會說清單該怎麼改。
describe('CREAFLY：擬真模式的示範', () => {
  it('清單外的招式，每一邊的正確示範用擬真模型飛都通過；清單上的至少一邊過不了', () => {
    const failing = new Set<string>();
    for (const skill of FLYABLE) {
      for (const side of (skill.sides ?? ['right']) as Side[]) {
        const run = skill.configure({ drone: DEFAULT_DRONE, arena: skill.venue ? ARENAS[skill.venue] : ARENAS.grass, fc: FC, side, flight: QUAD });
        if (!run.judge(run.demo(null).samples).success) failing.add(skill.id);
      }
    }
    expect([...failing].sort()).toEqual([...TEACHING_DEMO_ONLY].sort());
  }, 120_000);
});
