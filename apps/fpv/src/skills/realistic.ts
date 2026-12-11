import type { FlightModel } from '../physics/flight-model';

/**
 * CREAFLY：擬真物理（physics/quad.ts）下的示範。
 *
 * 示範駕駛是閉迴路（看著機身狀態打桿），換成擬真模型照樣飛得完，所以擬真模式的正確示範、分段起點、Ghost 對照都用擬真模型飛，
 * 跟學生自己飛的手感一致。例外：
 *   - 下面這些招式的示範腳本在擬真模型下過不了判定（時序是照原作手感調的），示範退回原作模型，畫面註明要自己調整時機；
 *   - 錯誤示範一律用原作模型（擬真模型下有些錯誤做法反而過得了，例如倒飛時槳卸載、一直給油門掉得比較少），
 *     旁邊的正確示範對照也一起用原作模型，兩邊才比得起來。
 * 清單由 tests/realistic-demos.test.ts 重算確認：清單上的過不了、清單外的都過。
 */
export const TEACHING_DEMO_ONLY: ReadonlySet<string> = new Set([
  'tornado-dive', 'knife-edge', 'butter-knife', 'tic-toc', 'inverted-yaw-spin', 'knife-edge-roll', 'trippy-spin-back-flip', 'double-flip-inverted-yaw-spin',
]);

/** 示範駕駛要用的飛行模型（undefined＝原作模型）。`mistake`：正在看的錯誤示範。 */
export const demoFlight = (skillId: string, mistake: string | null, flight: FlightModel | undefined): FlightModel | undefined =>
  flight && !mistake && !TEACHING_DEMO_ONLY.has(skillId) ? flight : undefined;
