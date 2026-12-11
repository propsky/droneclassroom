import type { DroneSpec } from '../config/drone';
import type { Vec3 } from '../math/vec3';
import type { Arena } from './arena';
import type { DroneState } from './state';
import { step, type Command } from './step';

/**
 * CREAFLY：飛行模型的接縫，未來接更擬真的無人機用（docs/v2-fpv.md「擬真路線圖」）。
 *
 * 飛控（fc/command.ts）把搖桿換成「機身角速度目標＋總推力」（Command），飛行模型把它變成下一個狀態。
 * 判定、示範、回放、畫面都只看 DroneState / FlightSample，所以換模型不用動它們。
 * 兩個模型：RATE_BODY＝原作的剛體模型（角速度一階追目標、推力沿機身上方、空氣阻力、重力）；
 * QUAD（physics/quad.ts）＝擬真：角速度 PID、四馬達混控與轉速延遲、地面效應、前飛卸載、槳洗／渦環。
 * 規則：一定要純函式、固定步長（STEP_MS）、同樣輸入同樣輸出（示範與回放靠這個重現）。
 */
export interface FlightModel {
  readonly id: string;
  /** 一個固定步長：不改 `s`，回傳新狀態。 */
  step(s: DroneState, cmd: Command, drone: DroneSpec, arena: Arena, dt: number | undefined, air: Vec3 | undefined, tMs: number): DroneState;
  /**
   * CREAFLY：放桿後機身還會多轉多少（秒 × 當時角速度）。示範駕駛照這個提前放桿，換模型時示範照樣翻得剛好。
   */
  rateLagS(drone: DroneSpec): number;
}

/** 原作的模型（AdisonStudio/fpv-trainer physics/step.ts）。 */
export const RATE_BODY: FlightModel = {
  id: 'rate-body',
  step: (s, cmd, drone, arena, dt, air, tMs) => step(s, cmd, drone, arena, dt, air, tMs),
  rateLagS: (drone) => drone.rateTimeConstantS, // 一階追蹤：多轉 ω·τ
};
