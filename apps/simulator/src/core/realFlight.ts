// 真實物理：剛體四軸飛行器（選配；一般關卡、足球、大亂鬥、程式模式、自動回家都能開）。
// 簡易物理（physics.ts 的 applyManualControls / integrate）一行都不動，舊關卡、舊錄製照舊。
// 設計與參數出處：docs/flight-physics.md。
//
// 每個 60Hz tick 分兩層：
//   外迴圈（每 tick 一次，像飛控的導航層）：
//     搖桿 → 目標傾角（Angle 自穩模式）、目標偏航角速度、集體油門。
//     油門三種來源：手動油門（放開停在原處，經過懸停卡一下）、定高（油門桿 = 爬升速度）、
//     位置追蹤（程式模式與自動回家：用 PD 追一條參考軌跡，像真的飛控執行航點）。
//   內迴圈（每 tick 8 個子步，480Hz，像飛控的姿態層）：
//     角度 P → 角速度 PI → 混控（X 型四顆馬達，飽和時姿態優先）→ 馬達一階延遲 →
//     每顆馬達的推力（含地面效應、槳流）→ 合力 / 合力矩 → 角速度、姿態、速度、位置積分。
//   推力跟著機身傾斜：往前的分量讓它走，往上的分量變少；左右兩側推力差才會讓它傾斜。
//
// 確定性（G-04）：只用四則運算、Math.sqrt、Math.floor、Math.imul 與 detSin / detCos，
// 不用 Math.exp / Math.log / Math.atan（各引擎最後一位可能不同）。槳流的抖動用 tick 編號做雜湊噪聲，
// 同一串輸入在 V8 與 JavaScriptCore、線上與伺服器重播都算出同一條軌跡。
// 極速：任何方向都低於簡易物理（約 8 < 8.3 m/s），切換物理不會讓排行榜變快。
import { detCos, detSin } from '@creafly/shared';
import {
  droneState,
  realFlight,
  forwardVec,
  rightVec,
  resetRealFlight,
  simTime,
  HOME_POSITION,
  TICK_HZ,
  type Vec3,
} from './droneState';
import type { ControlFrame } from './physics';
import { RealOptions } from './realOptions';

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const abs = (v: number): number => (v < 0 ? -v : v);

/**
 * 會隨模式改變的參數：最大傾角、姿態反應、阻力、定高。油門、重力、推重比、機體全場通用。
 * 一般關卡固定用 RealFlight.LEVEL（重播 hash 綁這一組）；足球依手感檔、大亂鬥的鬼另給一組。
 */
export interface RealFlightTuning {
  /** 最大傾角（弧度） */
  maxTilt: number;
  /** 推桿時姿態追目標的每 tick 比例（換算成角度迴路的時間常數） */
  attitudeGain: number;
  /** 鬆桿時回平的每 tick 比例 */
  levelGain: number;
  /** 一次阻力（1/s） */
  dragLinear: number;
  /** 二次阻力（1/m） */
  dragQuad: number;
  /** 定高：油門桿滿桿的爬升速度（m/s），放開停在原高度。沒有 = 油門桿直接加減油門 */
  climb?: number;
}

/** 程式模式與自動回家追的參考姿態（世界座標、公尺；機頭弧度，正 = 左轉） */
export interface TrackRef {
  position: Vec3;
  yaw: number;
}

// ---- 機體（教室用 250 級四軸；推重比 2，與舊版相同） ----
/** X 型四顆馬達：0 左前、1 右前、2 左後、3 右後 */
const SIGN_ROLL = [1, -1, 1, -1]; // 往右傾（roll +）要左邊推力大
const SIGN_PITCH = [-1, -1, 1, 1]; // 機頭下壓（pitch +）要後面推力大
const SIGN_YAW = [1, -1, -1, 1]; // 左轉（yaw +）：對角兩顆加速，反扭力讓機身轉

export class RealFlight {
  /** 重力加速度（m/s²，地球標準重力） */
  static readonly G = 9.80665;
  /** 滿油門推力是重量的幾倍 */
  static readonly THRUST_TO_WEIGHT = 2;
  /** 懸停油門（推力剛好等於重量） */
  static readonly HOVER = 1 / RealFlight.THRUST_TO_WEIGHT;
  /** 滿桿每 tick 加減的油門：1.5 秒從 0 到 100% */
  static readonly THROTTLE_PER_TICK = 1 / 90;
  /** 經過懸停點時卡住的 tick 數 */
  static readonly DETENT_TICKS = 15;
  /** 起飛鍵直接給的油門：比懸停多一點，慢慢升起 */
  static readonly TAKEOFF_THROTTLE = 0.6;
  /** 一般關卡、大亂鬥開「定高輔助」時，油門桿滿桿的升降速度（m/s） */
  static readonly ASSIST_CLIMB = 1.5;
  /** 起飛鍵（定高、位置追蹤）：升到地面上方這麼高 */
  static readonly TAKEOFF_HEIGHT = 1;
  /** 最大傾角（弧度，25°） */
  static readonly MAX_TILT = (25 * Math.PI) / 180;
  /** 一般關卡的姿態反應：每 tick 追目標的比例 ≈ 時間常數 0.12 秒 */
  static readonly ATTITUDE_GAIN = 0.13;
  /** 一次阻力（1/s） */
  static readonly DRAG_LINEAR = 0.4;
  /** 二次阻力（1/m） */
  static readonly DRAG_QUAD = 0.08;

  /** 每 tick 的子步數（內迴圈 480Hz） */
  static readonly SUBSTEPS = 8;
  /** 馬達轉速追命令的時間常數（秒）：小型無刷馬達約 15～30 ms */
  static readonly MOTOR_TAU = 0.02;
  /** 一顆馬達滿油門、另一側全關時的角加速度（rad/s²，每單位推力差） */
  static readonly TILT_AUTHORITY = 60;
  /** 偏航：反扭力比升力弱很多 */
  static readonly YAW_AUTHORITY = 15;
  /** 偏航的空氣阻尼（1/s） */
  static readonly YAW_DAMPING = 0.5;
  /** 角速度迴路 P（1/s）：配上馬達延遲，阻尼比約 0.7 */
  static readonly RATE_P = 25;
  /** 角速度迴路 I（1/s²）：吃掉槳流造成的不對稱 */
  static readonly RATE_I = 30;
  static readonly RATE_I_MAX = 20;
  /** 偏航角速度迴路 P */
  static readonly YAW_P = 12;
  /** 角度迴路追目標時最快轉多快（rad/s，約 290°/s） */
  static readonly MAX_TILT_RATE = 5;
  /** 混控給姿態的最大份量（馬達單位） */
  static readonly TILT_MIX_MAX = 0.35;
  static readonly YAW_MIX_MAX = 0.2;
  /** 地面效應：槳半徑（公尺）與槳面離機身中心的高度差 */
  static readonly GROUND_ROTOR_R = 0.18;
  static readonly GROUND_ROTOR_Z = 0.15;
  /** 懸停時槳下吹的速度（m/s，動量理論 v = √(T / 2ρA)） */
  static readonly WASH_INDUCED = 2.2;
  /** 下沉穿過自己的下洗氣流（渦環）時最多掉多少推力、每顆馬達抖多少 */
  static readonly WASH_LOSS = 0.18;
  static readonly WASH_SHAKE = 0.12;

  private static readonly DT = 1 / TICK_HZ;
  private static readonly H = 1 / (TICK_HZ * RealFlight.SUBSTEPS);
  /** 馬達一階延遲的每子步比例（後向 Euler：h / (τ + h)，不用 exp） */
  private static readonly MOTOR_K = RealFlight.H / (RealFlight.MOTOR_TAU + RealFlight.H);
  /** 一顆馬達滿轉的推力（每公斤，m/s²） */
  private static readonly MOTOR_ACCEL = (RealFlight.THRUST_TO_WEIGHT * RealFlight.G) / 4;

  /** 一般關卡的參數（與伺服器重播同一組，不要改） */
  static readonly LEVEL: RealFlightTuning = {
    maxTilt: RealFlight.MAX_TILT,
    attitudeGain: RealFlight.ATTITUDE_GAIN,
    levelGain: RealFlight.ATTITUDE_GAIN,
    dragLinear: RealFlight.DRAG_LINEAR,
    dragQuad: RealFlight.DRAG_QUAD,
  };

  // ---- 位置追蹤用的參考軌跡（程式模式、自動回家；每 tick 由呼叫端更新） ----
  private static ref: TrackRef = { position: { x: 0, y: 0, z: 0 }, yaw: 0 };
  private static refPrev: TrackRef = { position: { x: 0, y: 0, z: 0 }, yaw: 0 };
  private static refFresh = true;

  /** 同一架飛機飛得更快（大亂鬥的鬼）：阻力等比縮小，極速 × k，傾角與手感不變 */
  static faster(tune: RealFlightTuning, k: number): RealFlightTuning {
    if (k === 1) return tune;
    return { ...tune, dragLinear: tune.dragLinear / k, dragQuad: tune.dragQuad / (k * k) };
  }

  /** 一進真實物理：在空中就從懸停接手（不會一切換就掉下去），在地上油門歸零 */
  static enter(): void {
    if (droneState.isFlying && !droneState.returning) RealFlight.hover();
    else resetRealFlight();
  }

  /** 油門、馬達停在懸停，機身擺平、不轉（急停解除、空中切進真實物理、程式接手） */
  static hover(): void {
    const r = realFlight;
    r.throttle = RealFlight.HOVER;
    r.thrust = RealFlight.HOVER;
    r.pitch = 0;
    r.roll = 0;
    r.detent = 0;
    r.pitchRate = 0;
    r.rollRate = 0;
    r.yawRate = 0;
    r.m0 = r.m1 = r.m2 = r.m3 = RealFlight.HOVER;
    r.iPitch = r.iRoll = r.iVz = 0;
    r.holdOn = 1;
    r.holdY = droneState.position.y;
  }

  /** 馬達全關（測試、墜機斷槳） */
  static cut(): void {
    const r = realFlight;
    r.throttle = 0;
    r.thrust = 0;
    r.m0 = r.m1 = r.m2 = r.m3 = 0;
    r.holdOn = 0;
  }

  /** 起飛鍵：手動油門推到起飛油門；定高就設一個地面上方 1 m 的目標高度 */
  static takeoff(): void {
    const r = realFlight;
    if (r.throttle < RealFlight.TAKEOFF_THROTTLE) r.throttle = RealFlight.TAKEOFF_THROTTLE;
    r.detent = 0;
    r.holdOn = 1;
    r.holdY = HOME_POSITION.y + RealFlight.TAKEOFF_HEIGHT;
  }

  /** 機身傾角（弧度） */
  static tilt(): number {
    return Math.sqrt(realFlight.pitch * realFlight.pitch + realFlight.roll * realFlight.roll);
  }

  /** 四顆馬達的合推力（m/s²，等於每公斤受的力；不含地面效應與槳流） */
  static thrustAccel(): number {
    const r = realFlight;
    return (r.m0 + r.m1 + r.m2 + r.m3) * RealFlight.MOTOR_ACCEL;
  }

  /** 推力往上的分量減掉重力（m/s²）：正 = 往上加速，0 = 力平衡 */
  static netLift(): number {
    const ge = RealOptions.effective().groundEffect ? RealFlight.groundEffect() : 1;
    return RealFlight.thrustAccel() * ge * detCos(RealFlight.tilt()) - RealFlight.G;
  }

  /**
   * 地面效應：離地很近時，槳吹下去的氣流被地面擋住，同樣油門推力變大
   * （Cheeseman–Bennett：T / T∞ = 1 / (1 − (R / 4z)²)）。貼地約 +10%，離地半公尺就幾乎沒有。
   */
  static groundEffect(y: number = droneState.position.y): number {
    let z = y - HOME_POSITION.y + RealFlight.GROUND_ROTOR_Z;
    if (z < RealFlight.GROUND_ROTOR_Z) z = RealFlight.GROUND_ROTOR_Z;
    const s = RealFlight.GROUND_ROTOR_R / (4 * z);
    let q = s * s;
    if (q > 0.2) q = 0.2;
    return 1 / (1 - q);
  }

  /**
   * 槳流（渦環）：往下掉的速度接近槳下吹的速度時，飛機掉進自己吹下去的亂流，
   * 推力變小、每顆馬達忽大忽小（飛手說的 prop wash）。往旁邊飛就甩開了。
   * 回傳 0～1：0 = 沒有，1 = 最嚴重。sinkMps：沿推力軸往下的速度；sideMps：水平速度；thrust：合推力（m/s²）。
   */
  static washLevel(sinkMps: number, sideMps: number, thrust: number): number {
    if (sinkMps <= 0 || thrust <= 0.5) return 0;
    const vi = RealFlight.WASH_INDUCED * Math.sqrt(thrust / RealFlight.G);
    const x = sinkMps / vi;
    // 實測：0.5 < x < 1.7 之間掉推力，1.2 附近最嚴重（Veismann et al. 2022）
    if (x <= 0.5 || x >= 1.7) return 0;
    const s = x < 1.2 ? (x - 0.5) / 0.7 : (1.7 - x) / 0.5;
    const bump = s * s * (3 - 2 * s);
    const mu = sideMps / vi;
    return bump / (1 + 4 * mu * mu);
  }

  /** 槳流的每顆馬達噪聲：約 48Hz 的平滑雜湊噪聲（純整數運算，各引擎一致），平均 0、約 ±1 */
  static washNoise(step: number, motor: number): number {
    const span = 10;
    const k = Math.floor(step / span);
    const f = (step - k * span) / span;
    const a = RealFlight.hash(k, motor);
    const b = RealFlight.hash(k + 1, motor);
    return (a + (b - a) * f) * 1.7;
  }

  private static hash(k: number, motor: number): number {
    let h = Math.imul(k ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(motor + 1, 0xc2b2ae35);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
    h = Math.imul(h, 0x297a2d39);
    h ^= h >>> 15;
    return ((h >>> 0) / 4294967295) * 2 - 1;
  }

  /** 每 tick 追目標的比例 → 角度迴路的 P（1/s）。用 −ln(1−g) ≈ g(1 + g/2)，不用 log。 */
  static angleP(gain: number): number {
    const p = gain * (1 + gain / 2) * TICK_HZ;
    return clamp(p, 3, 11);
  }

  // ---------------------------------------------------------------------------
  // 外迴圈：搖桿 → 目標
  // ---------------------------------------------------------------------------
  private static windTmp = { x: 0, z: 0 };
  /** 這一 tick 的風（m/s，世界座標；儀表、風向袋用） */
  static lastWind = { x: 0, z: 0 };
  /** 上一 tick 的槳流嚴重度 0～1（儀表顯示用，不進 hash） */
  static lastWash = 0;
  /** 油門是飛控在控（定高、位置追蹤）還是飛手在控（儀表顯示用） */
  static autoThrottle = false;

  // 這一 tick 給內迴圈的目標（外迴圈寫、step 讀）
  private static tgtPitch = 0;
  private static tgtRoll = 0;
  private static tgtYawRate = 0;
  private static angleGainP = 7.8;

  /**
   * 一個 tick 的操控：油門、目標傾角、目標偏航角速度。
   * frame 為 null = 手動被鎖（倒數等）：手動油門不動、定高照樣定高、傾角回平。
   */
  static control(frame: ControlFrame | null, tune: RealFlightTuning = RealFlight.LEVEL): void {
    const r = realFlight;
    const flying = droneState.isFlying;
    const lift = frame ? clamp(frame.lift, -1, 1) : 0;
    const climb = tune.climb ?? (RealOptions.effective().altHold ? RealFlight.ASSIST_CLIMB : undefined);
    RealFlight.autoThrottle = climb !== undefined;
    if (climb !== undefined) {
      RealFlight.altitudeHold(lift, climb);
    } else if (frame) {
      if (lift === 0) r.detent = 0;
      else if (r.detent > 0) r.detent--;
      else {
        const prev = r.throttle;
        let next = clamp(prev + lift * RealFlight.THROTTLE_PER_TICK, 0, 1);
        const h = RealFlight.HOVER;
        if ((prev < h && next >= h) || (prev > h && next <= h)) {
          next = h;
          r.detent = RealFlight.DETENT_TICKS;
        }
        r.throttle = next;
      }
    }
    let tp = 0;
    let tr = 0;
    if (frame && flying) {
      const max = tune.maxTilt;
      tp = clamp(frame.forward, -1, 1) * max;
      tr = clamp(frame.right, -1, 1) * max;
      const m = Math.sqrt(tp * tp + tr * tr);
      if (m > max) {
        tp *= max / m;
        tr *= max / m;
      }
    }
    RealFlight.tgtPitch = tp;
    RealFlight.tgtRoll = tr;
    RealFlight.tgtYawRate = frame && flying ? frame.yawDelta * TICK_HZ : 0;
    RealFlight.angleGainP = RealFlight.angleP(tp !== 0 || tr !== 0 ? tune.attitudeGain : tune.levelGain);
    RealFlight.refFresh = true; // 回到搖桿：下次位置追蹤重新取參考速度
  }

  /**
   * 定高：油門桿 = 爬升速度；放開記住這個高度並守住（像空拍機）。
   * 地上沒推油門 = 馬達停；推了（或按起飛鍵）才起飛。
   */
  private static altitudeHold(lift: number, climb: number): void {
    const r = realFlight;
    const y = droneState.position.y;
    const vz = droneState.velocity.y * TICK_HZ;
    if (droneState.isGrounded && lift <= 0.05 && !r.holdOn) {
      r.throttle = 0;
      r.iVz = 0;
      return;
    }
    let vzSet: number;
    if (abs(lift) > 0.05) {
      vzSet = lift * climb;
      r.holdOn = 0;
    } else {
      if (!r.holdOn) {
        r.holdOn = 1;
        r.holdY = y;
      }
      vzSet = clamp(2 * (r.holdY - y), -climb, climb);
    }
    // 往下推到地上：關馬達，不要一直頂著地
    if (droneState.isGrounded && vzSet <= 0) {
      r.throttle = 0;
      r.holdOn = 0;
      r.iVz = 0;
      return;
    }
    RealFlight.verticalCollective(vzSet - vz, 4, 2);
  }

  /** 垂直速度誤差 → 集體油門（含傾斜補償、積分吃掉地面效應與阻力） */
  private static verticalCollective(vzErr: number, kp: number, ki: number): void {
    const r = realFlight;
    // 地上不累積（不然一離地就帶著一大截積分衝過頭）
    if (!droneState.isGrounded) r.iVz = clamp(r.iVz + vzErr * ki * RealFlight.DT, -3, 3);
    const az = clamp(kp * vzErr + r.iVz, -RealFlight.G * 0.8, RealFlight.G * 0.9);
    const c = detCos(RealFlight.tilt());
    r.throttle = clamp((RealFlight.G + az) / (RealFlight.THRUST_TO_WEIGHT * RealFlight.G * c), 0, 1);
  }

  /**
   * 位置追蹤（程式模式、自動回家／降落）：參考點每 tick 由呼叫端更新，
   * 用 PD 加參考速度前饋算出目標傾角與油門，跟搖桿一樣交給內迴圈。
   * 真機的飛控執行航點也是這樣：會落後一點、停下來有一點晃，不會瞬移到位。
   */
  static track(ref: TrackRef, tune: RealFlightTuning = RealFlight.LEVEL): void {
    const r = realFlight;
    const p = droneState.position;
    const v = droneState.velocity;
    const prev = RealFlight.refPrev;
    RealFlight.autoThrottle = true;
    if (RealFlight.refFresh) {
      prev.position.x = ref.position.x;
      prev.position.y = ref.position.y;
      prev.position.z = ref.position.z;
      prev.yaw = ref.yaw;
      RealFlight.refFresh = false;
    }
    const vrx = (ref.position.x - prev.position.x) * TICK_HZ;
    const vry = (ref.position.y - prev.position.y) * TICK_HZ;
    const vrz = (ref.position.z - prev.position.z) * TICK_HZ;
    const yawRateRef = (ref.yaw - prev.yaw) * TICK_HZ;
    prev.position.x = ref.position.x;
    prev.position.y = ref.position.y;
    prev.position.z = ref.position.z;
    prev.yaw = ref.yaw;
    RealFlight.ref.position.x = ref.position.x;
    RealFlight.ref.position.y = ref.position.y;
    RealFlight.ref.position.z = ref.position.z;
    RealFlight.ref.yaw = ref.yaw;

    const vx = v.x * TICK_HZ;
    const vy = v.y * TICK_HZ;
    const vz = v.z * TICK_HZ;

    // 地上、參考點也在地上：馬達停
    if (droneState.isGrounded && ref.position.y <= HOME_POSITION.y + 0.05) {
      r.throttle = 0;
      r.iVz = 0;
      RealFlight.tgtPitch = 0;
      RealFlight.tgtRoll = 0;
      RealFlight.tgtYawRate = 0;
      return;
    }

    // 水平：PD + 參考速度前饋 + 抵消參考速度下的阻力
    const kp = 3;
    const kd = 3.4;
    // 阻力是對空氣的速度：有風時飛控要多頂著風（真的飛控靠積分，這裡直接前饋風速）
    const w = RealOptions.windAt(simTime.tick, p.y, RealFlight.windTmp);
    const arx = vrx - w.x;
    const arz = vrz - w.z;
    const sr = Math.sqrt(arx * arx + arz * arz);
    const dragK = tune.dragLinear + tune.dragQuad * sr;
    let ax = kp * (ref.position.x - p.x) + kd * (vrx - vx) + dragK * arx;
    let az = kp * (ref.position.z - p.z) + kd * (vrz - vz) + dragK * arz;
    const aMax = RealFlight.G * tune.maxTilt; // tan θ ≈ θ（25° 時差 3%）
    const am = Math.sqrt(ax * ax + az * az);
    if (am > aMax) {
      ax *= aMax / am;
      az *= aMax / am;
    }
    const f = forwardVec(droneState.yaw);
    const rv = rightVec(droneState.yaw);
    let tp = (ax * f.x + az * f.z) / RealFlight.G;
    let tr = (ax * rv.x + az * rv.z) / RealFlight.G;
    const tm = Math.sqrt(tp * tp + tr * tr);
    if (tm > tune.maxTilt) {
      tp *= tune.maxTilt / tm;
      tr *= tune.maxTilt / tm;
    }
    RealFlight.tgtPitch = droneState.isFlying ? tp : 0;
    RealFlight.tgtRoll = droneState.isFlying ? tr : 0;
    RealFlight.angleGainP = 10;

    // 垂直：位置 P 變成爬升速度，再交給速度迴路
    const vzSet = clamp(2 * (ref.position.y - p.y) + vry, -4, 4);
    RealFlight.verticalCollective(vzSet - vy, 5, 0.8);

    // 機頭：角度誤差（包回 ±π）→ 偏航角速度
    let dy = ref.yaw - droneState.yaw;
    while (dy > Math.PI) dy -= 2 * Math.PI;
    while (dy < -Math.PI) dy += 2 * Math.PI;
    RealFlight.tgtYawRate = droneState.isFlying ? clamp(3 * dy + yawRateRef, -3, 3) : 0;
  }

  /** 位置追蹤後，有沒有穩穩停在參考點（程式指令要等飛機真的到了才算完成） */
  static settled(ref: TrackRef, tol = 0.12): boolean {
    const p = droneState.position;
    const v = droneState.velocity;
    const dx = ref.position.x - p.x;
    const dy = ref.position.y - p.y;
    const dz = ref.position.z - p.z;
    if (dx * dx + dy * dy + dz * dz > tol * tol) return false;
    const sp = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z) * TICK_HZ;
    if (sp > 0.3) return false;
    let dyaw = ref.yaw - droneState.yaw;
    while (dyaw > Math.PI) dyaw -= 2 * Math.PI;
    while (dyaw < -Math.PI) dyaw += 2 * Math.PI;
    return abs(dyaw) < 0.07;
  }

  // ---------------------------------------------------------------------------
  // 內迴圈＋剛體：8 個子步
  // ---------------------------------------------------------------------------
  /**
   * 推進一個 tick 的剛體（姿態、馬達、速度、位置）。
   * 地上推力撐不起重量就待在地上；撐得起就離地。回傳 false = 整個 tick 都在地上。
   */
  static step(tune: RealFlightTuning = RealFlight.LEVEL): boolean {
    const r = realFlight;
    const p = droneState.position;
    const v = droneState.velocity;
    const H = RealFlight.H;
    const mk = RealFlight.MOTOR_K;
    const ma = RealFlight.MOTOR_ACCEL;
    const G = RealFlight.G;
    // 速度改用 m/s 積分，最後換回每 tick 公尺
    let vx = v.x * TICK_HZ;
    let vy = v.y * TICK_HZ;
    let vz = v.z * TICK_HZ;
    let moved = false;
    const motors = [r.m0, r.m1, r.m2, r.m3];
    const cmd = [0, 0, 0, 0];
    const tgtP = RealFlight.tgtPitch;
    const tgtR = RealFlight.tgtRoll;
    const angP = RealFlight.angleGainP;
    const f = forwardVec(droneState.yaw);
    const rv = rightVec(droneState.yaw);
    let washMax = 0;
    const opts = RealOptions.effective();
    const useGround = opts.groundEffect;
    const useWash = opts.propWash;
    const wind = RealOptions.windAt(simTime.tick, p.y, RealFlight.lastWind);
    const wx = wind.x;
    const wz = wind.z;

    for (let s = 0; s < RealFlight.SUBSTEPS; s++) {
      // ---- 角度 P → 角速度 PI → 混控 ----
      const rateP = clamp(angP * (tgtP - r.pitch), -RealFlight.MAX_TILT_RATE, RealFlight.MAX_TILT_RATE);
      const rateR = clamp(angP * (tgtR - r.roll), -RealFlight.MAX_TILT_RATE, RealFlight.MAX_TILT_RATE);
      const ep = rateP - r.pitchRate;
      const er = rateR - r.rollRate;
      const airborne = !droneState.isGrounded;
      if (airborne) {
        r.iPitch = clamp(r.iPitch + ep * RealFlight.RATE_I * H, -RealFlight.RATE_I_MAX, RealFlight.RATE_I_MAX);
        r.iRoll = clamp(r.iRoll + er * RealFlight.RATE_I * H, -RealFlight.RATE_I_MAX, RealFlight.RATE_I_MAX);
      }
      const unit = 4 * RealFlight.TILT_AUTHORITY;
      const uP = clamp((RealFlight.RATE_P * ep + r.iPitch) / unit, -RealFlight.TILT_MIX_MAX, RealFlight.TILT_MIX_MAX);
      const uR = clamp((RealFlight.RATE_P * er + r.iRoll) / unit, -RealFlight.TILT_MIX_MAX, RealFlight.TILT_MIX_MAX);
      const uY = clamp(
        (RealFlight.YAW_P * (RealFlight.tgtYawRate - r.yawRate)) / (4 * RealFlight.YAW_AUTHORITY),
        -RealFlight.YAW_MIX_MAX,
        RealFlight.YAW_MIX_MAX,
      );
      // 飽和時姿態優先：先排出差量，再把集體油門擠進 [0, 1] 剩下的空間
      let lo = 0;
      let hi = 0;
      for (let i = 0; i < 4; i++) {
        const d = SIGN_PITCH[i]! * uP + SIGN_ROLL[i]! * uR + SIGN_YAW[i]! * uY;
        cmd[i] = d;
        if (d < lo) lo = d;
        if (d > hi) hi = d;
      }
      // 地上、油門 0：不要為了「修姿態」把馬達轉起來
      const collective = clamp(r.throttle, airborne ? -lo : 0, 1 - hi);
      for (let i = 0; i < 4; i++) {
        const c = airborne || r.throttle > 0 ? clamp(collective + cmd[i]!, 0, 1) : 0;
        motors[i] = motors[i]! + (c - motors[i]!) * mk;
      }

      // ---- 每顆馬達的推力（地面效應、槳流） ----
      const ge = useGround ? RealFlight.groundEffect(p.y) : 1;
      const tilt = Math.sqrt(r.pitch * r.pitch + r.roll * r.roll);
      const cosT = detCos(tilt);
      const raw = (motors[0]! + motors[1]! + motors[2]! + motors[3]!) * ma * ge;
      const ax0 = vx - wx;
      const az0 = vz - wz;
      const side = Math.sqrt(ax0 * ax0 + az0 * az0);
      const wash = airborne && useWash ? RealFlight.washLevel(-vy * cosT, side, raw) : 0;
      if (wash > washMax) washMax = wash;
      let total = 0;
      let tq = 0;
      let tr = 0;
      let ty = 0;
      const step = simTime.tick * RealFlight.SUBSTEPS + s;
      for (let i = 0; i < 4; i++) {
        let t = motors[i]! * ma * ge;
        if (wash > 0) {
          t *= (1 - RealFlight.WASH_LOSS * wash) * (1 + RealFlight.WASH_SHAKE * wash * RealFlight.washNoise(step, i));
        }
        total += t;
        tq += SIGN_PITCH[i]! * t;
        tr += SIGN_ROLL[i]! * t;
        ty += SIGN_YAW[i]! * motors[i]!;
      }

      // ---- 地上：推力撐不起重量就不動 ----
      if (droneState.isGrounded) {
        if (total * cosT - G <= 0) {
          vx = vy = vz = 0;
          r.pitch = r.roll = 0;
          r.pitchRate = r.rollRate = r.yawRate = 0;
          r.iPitch = r.iRoll = 0;
          continue;
        }
        droneState.isGrounded = false;
        droneState.isFlying = true;
      }

      // ---- 轉動：推力差 → 角加速度 ----
      const k = RealFlight.TILT_AUTHORITY / ma; // 每單位推力加速度的角加速度
      r.pitchRate += tq * k * H;
      r.rollRate += tr * k * H;
      r.yawRate += (ty * RealFlight.YAW_AUTHORITY - RealFlight.YAW_DAMPING * r.yawRate) * H;
      r.pitch += r.pitchRate * H;
      r.roll += r.rollRate * H;
      droneState.yaw += r.yawRate * H;

      // ---- 移動：推力沿機身傾斜方向 + 重力 + 阻力 ----
      const tl = Math.sqrt(r.pitch * r.pitch + r.roll * r.roll);
      let ax = 0;
      let az = 0;
      if (tl > 1e-9) {
        const sideA = total * detSin(tl);
        const fwd = (sideA * r.pitch) / tl;
        const rgt = (sideA * r.roll) / tl;
        ax = f.x * fwd + rv.x * rgt;
        az = f.z * fwd + rv.z * rgt;
      }
      const up = total * detCos(tl) - G;
      // 阻力對空氣的速度（有風時 = 地速 − 風速）
      const rx = vx - wx;
      const rz = vz - wz;
      const speed = Math.sqrt(rx * rx + vy * vy + rz * rz);
      const kd = tune.dragLinear + tune.dragQuad * speed;
      vx += (ax - kd * rx) * H;
      vy += (up - kd * vy) * H;
      vz += (az - kd * rz) * H;
      p.x += vx * H;
      p.y += vy * H;
      p.z += vz * H;
      moved = true;
    }

    r.m0 = motors[0]!;
    r.m1 = motors[1]!;
    r.m2 = motors[2]!;
    r.m3 = motors[3]!;
    r.thrust = (r.m0 + r.m1 + r.m2 + r.m3) / 4;
    RealFlight.lastWash = washMax;
    v.x = vx / TICK_HZ;
    v.y = vy / TICK_HZ;
    v.z = vz / TICK_HZ;
    droneState.attitudePitch = r.pitch;
    droneState.attitudeRoll = r.roll;
    return moved;
  }

  /** 落地：姿態擺平、角速度歸零（馬達照油門轉，推上去就再起飛） */
  static landed(): void {
    const r = realFlight;
    r.pitch = r.roll = 0;
    r.pitchRate = r.rollRate = r.yawRate = 0;
    r.iPitch = r.iRoll = 0;
    droneState.attitudePitch = 0;
    droneState.attitudeRoll = 0;
  }

  /** 位置追蹤下次重新取參考速度（剛開始追、換參考來源） */
  static resetTrack(): void {
    RealFlight.refFresh = true;
  }
}
