import { collisionRadiusM, GRAVITY, maxThrustN, type DroneSpec } from '../config/drone';
import { integrateBody, rotate } from '../math/quat';
import { add, cross, dot, length, scale, sub, vec3, type Vec3 } from '../math/vec3';
import type { Arena } from './arena';
import { hitWhileLanded, resolveCollisions } from './collision';
import type { FlightModel } from './flight-model';
import type { DroneState } from './state';
import { STEP_MS, type Command } from './step';

/**
 * CREAFLY：擬真飛行模型（設定裡的「飛行物理：擬真」；原作模型見 physics/step.ts）。
 *
 * 原作：機身角速度直接一階追目標，推力沿機身上方、要多少有多少。這裡改成真的四軸：
 *   1. 角速度 PID（Betaflight 的內迴圈）：目標 − 量到的角速度 → 要的角加速度 → 力矩（× 慣量）
 *   2. 混控器：總推力＋三軸力矩 → 四顆馬達的推力；推不出來時照 airmode 移油門、再縮力矩
 *   3. 馬達有轉速延遲（加速快、減速慢），怠速有一點推力
 *   4. 空氣：地面效應（貼地多一點推力）、前飛時槳葉卸載（越快推力越少，極速因此變低）、
 *      平移升力（側風吹過槳盤效率變好）、垂直往下掉進自己的下洗氣流＝渦環／槳洗（推力掉、機身抖）
 *   5. 力矩 → 角加速度用完整的剛體方程（含陀螺效應 ω × Iω）
 * 數字是 5 吋花式機的典型值 [GUESS]；同樣輸入同樣輸出（槳洗的抖動用固定頻率的正弦，不用亂數）。
 */

/** 馬達與 PID 的狀態，跟著 DroneState 走（原作模型沒有這欄）。 */
export interface QuadState {
  motors: [number, number, number, number]; // N，實際推力：右前、左前、右後、左後（同 render/drone-mesh MOTORS）
  iTerm: Vec3; // rad/s·s，PID 積分
  omegaPrev: Vec3; // rad/s，上一步的角速度（D 項用）
}

/** 馬達位置（機身座標的 x、z 符號：右前、左前、右後、左後）與槳的轉向（+1 讓機身往 +Y＝左轉的反扭力）。 */
const MOTOR_X = [1, -1, 1, -1] as const;
const MOTOR_Z = [-1, -1, 1, 1] as const;
const MOTOR_SPIN = [-1, 1, 1, -1] as const; // Betaflight 預設「內轉」：右後、左前順時針

const AIR_DENSITY = 1.225; // kg/m³
const MOTOR_TAU_UP_S = 0.025; // 馬達加速時間常數 [GUESS：5 吋 2207 馬達約 20–30 ms]
const MOTOR_TAU_DOWN_S = 0.04; // 減速比較慢（沒有主動煞車）
const IDLE_SHARE = 0.02; // 解鎖怠速：每顆最大推力的 2%（dshot_idle_value 5.5% 的轉速）
const YAW_TORQUE_PER_N = 0.03; // 槳的反扭力 / 推力，m [GUESS]
const INERTIA_K = vec3(0.64, 1.0, 0.64); // 慣量 = 質量 × 軸距² × 這個（預設機約 0.0025／0.0045／0.0025 kg·m²）
export const PID = { p: 35, i: 60, d: 1.0, iLimit: 0.6, iRelax: 0.7 } as const; // 角加速度 = p·誤差 + i·∫誤差 − d·Δω/步；誤差超過 iRelax rad/s（猛打桿）時不積分（Betaflight iterm_relax）
const PITCH_SPEED_MS = 55; // 全轉速時的槳節速度（5 吋 4.3 吋螺距、3 萬轉）
const INFLOW_GAIN = 0.5; // 前飛卸載的強度（線性理論 1 太誇張，和平移升力互相抵一部分）[GUESS]
const TRANSLATIONAL_LIFT = 0.1; // 側向氣流讓推力最多 +10%
const GROUND_EFFECT = 0.15; // 貼地最多 +15%
const GROUND_EFFECT_M = 0.4; // 離地這個高度以上就沒有
const VRS_LOSS = 0.3; // 渦環最嚴重時推力少三成
const WASH_ACCEL = 90; // 槳洗最嚴重時的擾動角加速度，rad/s²

/** 從機身規格推出來的數字。 */
export interface QuadSpec {
  armM: number; // 馬達到機身中心在 x、z 各自的距離
  inertia: Vec3; // kg·m²
  maxMotorN: number;
  idleN: number;
  diskAreaM2: number; // 一片槳的面積
  hoverMotorN: number; // 懸停時每顆的推力
}

export function quadSpec(d: DroneSpec): QuadSpec {
  const armM = d.wheelbaseMm / 2000 / Math.SQRT2;
  const r2 = d.massKg * (d.wheelbaseMm / 2000) ** 2;
  const maxMotorN = maxThrustN(d) / d.motorCount;
  const radius = (d.propInch * 0.0254) / 2;
  return { armM, inertia: scale3(INERTIA_K, r2), maxMotorN, idleN: IDLE_SHARE * maxMotorN, diskAreaM2: Math.PI * radius * radius, hoverMotorN: (d.massKg * GRAVITY) / d.motorCount };
}

const scale3 = (a: Vec3, s: number): Vec3 => vec3(a.x * s, a.y * s, a.z * s);
const mul = (a: Vec3, b: Vec3): Vec3 => vec3(a.x * b.x, a.y * b.y, a.z * b.z);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const sum4 = (m: readonly number[]) => m[0]! + m[1]! + m[2]! + m[3]!;

/** 每顆馬達要的推力：總推力平分，再加上三軸力矩。超出範圍時照 airmode：先把整體上下移，還不夠才把力矩等比例縮小。 */
export function mix(thrust: number, torque: Vec3, q: QuadSpec): [number, number, number, number] {
  const a = q.armM;
  const diff = [0, 1, 2, 3].map((i) => (-MOTOR_Z[i]! * torque.x + MOTOR_X[i]! * torque.z) / (4 * a) + (MOTOR_SPIN[i]! * torque.y) / (4 * YAW_TORQUE_PER_N));
  const span = Math.max(...diff) - Math.min(...diff);
  const room = q.maxMotorN - q.idleN;
  const k = span > room ? room / span : 1;
  const d = diff.map((v) => v * k);
  const lo = q.idleN - Math.min(...d);
  const hi = q.maxMotorN - Math.max(...d);
  const each = clamp(thrust / 4, lo, Math.max(lo, hi));
  return d.map((v) => clamp(each + v, q.idleN, q.maxMotorN)) as [number, number, number, number];
}

/** 四顆馬達推力產生的機身力矩（不含空氣的擾動）。 */
export function motorTorque(m: readonly number[], q: QuadSpec): Vec3 {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < 4; i++) {
    x += -MOTOR_Z[i]! * q.armM * m[i]!;
    z += MOTOR_X[i]! * q.armM * m[i]!;
    y += MOTOR_SPIN[i]! * YAW_TORQUE_PER_N * m[i]!;
  }
  return vec3(x, y, z);
}

/**
 * 空氣對推力的倍率與槳洗強度（0–1）。`rel` 是相對空氣的速度（世界座標），`up` 是機身上方，`motorN` 是每顆實際推力，
 * `collectiveN` 是油門要的每顆推力（下洗氣流有多強看它；用實際推力的話，抖動 → PID 加推力 → 更抖，會自己放大）。
 */
export function aero(rel: Vec3, up: Vec3, heightM: number, motorN: number, q: QuadSpec, collectiveN = motorN): { factor: number; wash: number } {
  const axial = dot(rel, up); // > 0：順著推力方向飛（空氣從槳上方灌進來）
  const inPlane = length(sub(rel, scale(up, axial)));
  const vh = Math.sqrt(Math.max(motorN, 1e-3) / (2 * AIR_DENSITY * q.diskAreaM2)); // 懸停時的誘導速度
  const pitchSpeed = PITCH_SPEED_MS * Math.sqrt(clamp(motorN / q.maxMotorN, 0.01, 1));
  const inflow = clamp(1 - (INFLOW_GAIN * axial) / pitchSpeed, 0, 1.1);
  const translational = 1 + TRANSLATIONAL_LIFT * Math.min(1, (inPlane / vh) ** 2);
  const near = clamp(1 - heightM / GROUND_EFFECT_M, 0, 1);
  const ground = 1 + GROUND_EFFECT * near * near * Math.max(0, up.y);
  // 渦環：往下掉的速度約是誘導速度的 0.5–1.5 倍、又沒什麼側向速度時最嚴重
  const ratio = -axial / vh;
  const bell = clamp(1 - ((ratio - 1) / 0.6) ** 2, 0, 1);
  const load = clamp(collectiveN / q.hoverMotorN, 0, 1); // 槳沒在出力（怠速、上鎖）就沒有下洗氣流可掉進去
  const wash = bell * clamp(1 - inPlane / (1.2 * vh), 0, 1) * load;
  return { factor: inflow * translational * ground * (1 - VRS_LOSS * wash), wash };
}

/** 槳洗的抖動：三軸各自幾個不成倍數的頻率疊在一起（看起來亂、但每次一樣）。 */
function washWobble(tMs: number): Vec3 {
  const s = tMs / 1000;
  const w = (a: number, b: number, c: number) => (Math.sin(2 * Math.PI * a * s) + Math.sin(2 * Math.PI * b * s + 1.3) + Math.sin(2 * Math.PI * c * s + 2.1)) / 3;
  return vec3(w(7.3, 13.1, 19.7), w(5.1, 11.3, 17.9) * 0.4, w(8.9, 12.7, 23.3));
}

const first = (s: DroneState, cmd: Command, q: QuadSpec): QuadState =>
  s.quad ?? { motors: mix(cmd.thrust, vec3(), q).map((m) => (armedOf(cmd) ? m : 0)) as QuadState['motors'], iTerm: vec3(), omegaPrev: s.omega };

const armedOf = (cmd: Command) => cmd.armed ?? cmd.thrust > 0;

const approach = (m: number, target: number, dt: number) => m + (target - m) * (1 - Math.exp(-dt / (target > m ? MOTOR_TAU_UP_S : MOTOR_TAU_DOWN_S)));

/** 擬真模型的一步。純函式。 */
export function quadStep(s: DroneState, cmd: Command, drone: DroneSpec, arena: Arena, dt = STEP_MS / 1000, air: Vec3 = vec3(), tMs = 0): DroneState {
  if (s.crashed) return s;
  const qs = quadSpec(drone);
  const prev = first(s, cmd, qs);
  const armed = armedOf(cmd);
  const weight = drone.massKg * GRAVITY;
  const up = rotate(s.q, vec3(0, 1, 0));
  const rel = sub(s.vel, air);
  const motorAvg = sum4(prev.motors) / 4;
  const { factor, wash } = aero(rel, up, s.pos.y, motorAvg, qs, armed ? cmd.thrust / 4 : 0);

  if (s.landed) {
    // 地上：馬達照油門轉起來，PID 不動作（Betaflight 低油門時不累積 I、不讓機身在地上翻）；推力夠才離地
    const target = armed ? clamp(cmd.thrust / 4, qs.idleN, qs.maxMotorN) : 0;
    const motors = prev.motors.map((m) => approach(m, target, dt)) as QuadState['motors'];
    const quad: QuadState = { motors, iTerm: vec3(), omegaPrev: vec3() };
    if (sum4(motors) * factor * up.y <= weight) return { ...hitWhileLanded(s, arena, collisionRadiusM(drone), tMs), quad };
    return fly(s, { ...prev, motors }, motors, factor, 0, drone, arena, dt, air, tMs, qs);
  }

  // PID：要的角加速度 → 力矩 → 混控
  let iTerm = vec3();
  let targets: QuadState['motors'] = [0, 0, 0, 0];
  if (armed) {
    const err = sub(cmd.rateTarget, s.omega);
    const integrate = (i: number, e: number) => (Math.abs(e) > PID.iRelax ? i : clamp(i + e * dt, -PID.iLimit, PID.iLimit));
    iTerm = vec3(integrate(prev.iTerm.x, err.x), integrate(prev.iTerm.y, err.y), integrate(prev.iTerm.z, err.z));
    const dOmega = sub(s.omega, prev.omegaPrev);
    const alpha = sub(add(scale(err, PID.p), scale(iTerm, PID.i)), scale(dOmega, PID.d / dt));
    const gyro = cross(s.omega, mul(qs.inertia, s.omega)); // 先補掉陀螺效應，翻滾時偏航才不會被帶走
    targets = mix(cmd.thrust, add(mul(qs.inertia, alpha), gyro), qs);
  }
  const motors = prev.motors.map((m, i) => approach(m, targets[i]!, dt)) as QuadState['motors'];
  return fly(s, { motors, iTerm, omegaPrev: s.omega }, motors, factor, wash, drone, arena, dt, air, tMs, qs);
}

function fly(s: DroneState, quad: QuadState, motors: readonly number[], factor: number, wash: number, drone: DroneSpec, arena: Arena, dt: number, air: Vec3, tMs: number, qs: QuadSpec): DroneState {
  const real = motors.map((m) => m * factor);
  const torque = add(motorTorque(real, qs), mul(qs.inertia, scale(washWobble(tMs), WASH_ACCEL * wash)));
  const gyro = cross(s.omega, mul(qs.inertia, s.omega));
  const alpha = sub(torque, gyro);
  const omega = add(s.omega, vec3((alpha.x / qs.inertia.x) * dt, (alpha.y / qs.inertia.y) * dt, (alpha.z / qs.inertia.z) * dt));
  const q = integrateBody(s.q, omega, dt);
  const rel = sub(s.vel, air);
  const drag = scale(rel, -(drone.linearDrag + drone.dragCoeff * length(rel)));
  const force = add(add(rotate(q, vec3(0, sum4(real), 0)), drag), vec3(0, -drone.massKg * GRAVITY, 0));
  const vel = add(s.vel, scale(force, dt / drone.massKg));
  const pos = add(s.pos, scale(vel, dt));
  return resolveCollisions({ ...s, pos, vel, q, omega, landed: false, quad }, arena, collisionRadiusM(drone), tMs);
}

/** 給 FlightSim 與畫面：目前四顆馬達加起來的推力（沒有擬真狀態時回 null）。 */
export const quadThrust = (s: DroneState): number | null => (s.quad ? (s.crashed ? 0 : sum4(s.quad.motors)) : null);

/** 放桿後的等效延遲：PID＋馬達減速，量起來約 0.05 s（原作 0.03 s；tests/quad.test.ts 檢查）。 */
export const QUAD_RATE_LAG_S = 0.05;

export const QUAD: FlightModel = {
  id: 'quad',
  step: (s, cmd, drone, arena, dt, air, tMs) => quadStep(s, cmd, drone, arena, dt, air, tMs),
  rateLagS: () => QUAD_RATE_LAG_S,
};
