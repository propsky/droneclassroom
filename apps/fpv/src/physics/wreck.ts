import { collisionRadiusM, GRAVITY, type DroneSpec } from '../config/drone';
import { fromAxisAngle, IDENTITY, integrateBody, multiply, tiltDeg, yawOnly, type Quat } from '../math/quat';
import { add, DEG, length, scale, vec3, type Vec3 } from '../math/vec3';
import type { Arena } from './arena';
import { resolveCollisions } from './collision';
import type { DroneState } from './state';

/**
 * CREAFLY：墜毀之後。原作墜毀就把機體定格在撞到的地方（撞樹會掛在半空），也就沒有「翻倒在地上」。
 * 這裡讓殘骸照重力掉下來（會沿著樹冠、鼓面滑），被托住就停成「正面朝上」或「翻倒」：
 * - 正面朝上：上鎖再解鎖（Betaflight 摔機後也要先關再開）就恢復成停在地上，可以再起飛。
 * - 翻倒：開翻龜（Betaflight 的 flip over after crash）、解鎖、右搖桿往要翻的方向推，馬達反轉把它翻過來。
 * 殘骸狀態：crashed = true；landed = true 表示已經停住（掉落中是 false）。
 */

/** 這一步殘骸看的輸入（已經過 arm gate：沒解鎖時 arm = false）。 */
export interface WreckInput {
  arm: boolean;
  turtle?: boolean;
  roll: number;
  pitch: number;
}

export const TURTLE_RATE_DEG = 300; // 全桿時翻轉速度 °/s [GUESS：一般 5 吋翻龜約半秒翻過來]
export const TURTLE_STICK = 0.3; // 搖桿推超過這麼多才開始翻
export const SETTLE_TILT_DEG = 25; // 翻到離正面這麼近，就自己倒平
const AIR_DRAG = 0.4; // 殘骸掉落時的空氣阻力（1/s），只是讓它別掉得像石頭

/** 停住時的姿態：偏正就擺正，偏倒就整個翻倒（機頭方向不變）。 */
export function restPose(q: Quat): Quat {
  const heading = yawOnly(q);
  return tiltDeg(q) < 90 ? heading : multiply(heading, fromAxisAngle(vec3(0, 0, 1), Math.PI));
}

export const isUpright = (s: DroneState): boolean => tiltDeg(s.q) < 1;

/** 殘骸的一步：掉落、停住、翻龜、或恢復成可以起飛。純函式。 */
export function wreckStep(s: DroneState, input: WreckInput, drone: DroneSpec, arena: Arena, dt: number, tMs = 0): DroneState {
  if (!s.crashed) return s;
  if (!s.landed) return fall(s, drone, arena, dt, tMs);
  if (isUpright(s)) {
    // 擺正了：先看到一次上鎖，再解鎖就恢復（沒解鎖時被撞的也一樣要解鎖才算，墜毀訊息不會一閃就不見）
    if (!input.arm) return s.rearm ? s : { ...s, rearm: true };
    if (!s.rearm) return s;
    const { rearm: _done, ...rest } = s;
    return { ...rest, crashed: false, crashReason: null, landed: true, vel: vec3(), omega: vec3() };
  }
  const push = Math.max(Math.abs(input.roll), Math.abs(input.pitch));
  if (input.turtle && input.arm && push > TURTLE_STICK) {
    const rate = TURTLE_RATE_DEG * DEG * push;
    // 跟一般飛行同一套符號（fc/rates.ts rateTarget）：只取推得比較多的那一軸
    const omega: Vec3 = Math.abs(input.pitch) >= Math.abs(input.roll)
      ? vec3(-Math.sign(input.pitch) * rate, 0, 0)
      : vec3(0, 0, -Math.sign(input.roll) * rate);
    const q = integrateBody(s.q, omega, dt);
    if (tiltDeg(q) < SETTLE_TILT_DEG) return { ...s, q: yawOnly(q), omega: vec3() }; // 翻過頭頂，自己倒平
    return { ...s, q, omega };
  }
  // 沒在翻：翻到一半放開就倒回去（偏哪邊倒哪邊）
  return s.omega.x || s.omega.z || 180 - tiltDeg(s.q) > 0.5 ? { ...s, q: restPose(s.q), omega: vec3() } : s;
}

function fall(s: DroneState, drone: DroneSpec, arena: Arena, dt: number, tMs: number): DroneState {
  const radius = collisionRadiusM(drone);
  const vel = add(scale(s.vel, 1 - AIR_DRAG * dt), vec3(0, -GRAVITY * dt, 0));
  const pos = add(s.pos, scale(vel, dt));
  // 碰撞只看位置（球形碰撞體），姿態當成水平，才不會因為「傾斜落地」又判一次墜毀
  const r = resolveCollisions({ ...s, pos, vel, q: IDENTITY, crashed: false, crashReason: null, landed: false }, arena, radius, tMs);
  const held = r.landed || (!r.crashed && r.vel.y > -1e-6 && length(r.vel) < 0.05); // 落地，或停在鼓面之類的平台上
  if (held) return { ...s, pos: r.pos, vel: vec3(), omega: vec3(), q: restPose(s.q), landed: true };
  return { ...s, pos: r.pos, vel: r.crashed ? vec3() : r.vel, landed: false };
}
