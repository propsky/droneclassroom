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
 * 目前只有原作的剛體模型（角速度一階追目標、推力沿機身上方、空氣阻力、重力）。之後可以接：
 *   - 四顆馬達：混控器把 Command 分給四顆馬達，馬達有轉速延遲與推力曲線、電池電壓下降（outputs.motors）
 *   - 螺旋槳效應：槳洗、地面效應、渦環狀態（VRS）、前飛升力
 *   - 真正的 PID 內迴圈（角速度誤差 → 力矩 → 慣量），取代目前的一階追蹤
 * 規則：一定要純函式、固定步長（STEP_MS）、同樣輸入同樣輸出（示範與回放靠這個重現）。
 */
export interface FlightModel {
  readonly id: string;
  /** 一個固定步長：不改 `s`，回傳新狀態。 */
  step(s: DroneState, cmd: Command, drone: DroneSpec, arena: Arena, dt: number | undefined, air: Vec3 | undefined, tMs: number): DroneState;
}

/** 原作的模型（AdisonStudio/fpv-trainer physics/step.ts）。 */
export const RATE_BODY: FlightModel = {
  id: 'rate-body',
  step: (s, cmd, drone, arena, dt, air, tMs) => step(s, cmd, drone, arena, dt, air, tMs),
};
