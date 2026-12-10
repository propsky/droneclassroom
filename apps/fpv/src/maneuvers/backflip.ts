import { DEFAULT_RECOVERY } from '../analysis/metrics';
import type { ManeuverDef } from './types';

/** Backflip 360° — data only; the simulator knows nothing about it (spec 招式模組). */
export const BACKFLIP: ManeuverDef = {
  id: 'backflip',
  name: 'Backflip 360°',
  description: '向後翻轉 360° 並回到穩定懸停，掉高越少越好。',
  axis: 'pitch',
  direction: -1,
  rotationDeg: 360,
  doneDeg: 350, // [GUESS]
  startRateDps: 100, // [GUESS]
  start: { altitude: 10, pitchDeg: 0, speed: 3 }, // in forward flight (Tricktionary #4) [GUESS]
  phases: [
    { id: 'prep', name: '1 準備', goal: '確認位置、空間、起始高度與輸入', throttle: '維持懸停', stick: '置中' },
    { id: 'entry', name: '2 起翻', goal: '起跳並開始向後旋轉', throttle: '短暫加油後收油', stick: 'pitch 往下拉（向後翻）' },
    { id: 'rotate', name: '3 旋轉', goal: '完成旋轉，每 90° 認姿態', throttle: '倒飛時保持低油門', stick: '維持 pitch，接近 360° 前放開' },
    { id: 'recover', name: '4 改出', goal: '回正、穩定、修高度、懸停', throttle: '加油煞住下墜，再回懸停值', stick: '置中，小幅修正' },
  ],
  ghostStepDeg: 45,
  recovery: DEFAULT_RECOVERY,
  thresholds: {
    maxLossM: 3,
    offAxisDeg: 20,
    recoveryMs: 1500,
    wobbleDeg: 25,
    releaseLateDeg: 350,
    wrongWayDeg: 90,
    timeoutMs: 6000,
    releaseThrottleTol: 0.05, // spec: 懸停值 ±5%
  },
  demo: { hoverMs: 1000, punchThrottle: 0.6, punchMs: 200, flipThrottle: 0.12, releaseDeg: 340 },
  mistakes: [
    // Holding only hover throttle barely differs at 670 °/s (vertical thrust over a full turn nearly cancels); holding the punch does.
    { id: 'throttle-held', name: '起跳後油門沒收', phase: 'rotate', hint: '左桿：起跳的油門一直沒收，翻正時高速往下掉，要補很多油才煞得住', demo: { flipThrottle: 0.6 }, fails: false }, // falls twice as fast, but the 3 m loss limit is not reached
    { id: 'late-release', name: '放桿太晚', phase: 'rotate', hint: '右桿：轉到約 375° 才放 pitch，翻過頭', demo: { releaseDeg: 375 } },
    { id: 'late-brake', name: '翻正後補油太晚', phase: 'recover', hint: '左桿：回正後 0.4 秒才加油煞車', demo: { brakeDelayMs: 400 }, fails: false }, // 0.35 m more loss: within the [GUESS] 3 m limit
  ],
};
