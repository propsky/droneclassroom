// 墜毀與倒回（真實物理的細項「撞太快會墜毀」）：撞牆、撞障礙、重重摔地夠快就墜毀，
// 停 1.5 秒後自動倒回 5 秒前飛過的位置，懸停接著飛。小孩撞了不用整關重來。
// 只在一般關卡的手動飛行（程式模式、自動回家、足球、大亂鬥不墜毀）。
//
// 確定性：路徑記錄每 6 tick 取一次樣，跟 tick 編號走，不看畫面幀率；墜毀、倒回都由物理狀態決定。
// 計時開始（錄製起點）與伺服器重播開始都清空記錄，兩邊倒回去的是同一個點。
import { droneState, flags, onDroneReset, resetRealFlight, simTime, HOME_POSITION, TICK_HZ } from './droneState';
import { bus, sound } from './events';
import type { ImpactSurface } from './impact';
import { RealFlight } from './realFlight';
import { RealOptions } from './realOptions';

interface Sample {
  tick: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export class CrashRewind {
  /** 撞牆／障礙超過這個速度（m/s）墜毀；慢慢碰只會被擋住 */
  static readonly WALL_MPS = 4;
  /** 落地往下超過這個速度（m/s）墜毀（正常降落 1 m/s 以下） */
  static readonly FLOOR_MPS = 5;
  /** 墜毀後停多久才倒回（tick） */
  static readonly FREEZE_TICKS = 90;
  /** 倒回多久以前（tick） */
  static readonly BACK_TICKS = 300;
  static readonly SAMPLE_EVERY = 6;
  /** 最多留幾筆（比倒回時間多一點） */
  private static readonly MAX_SAMPLES = 70;

  private static samples: Sample[] = [];
  private static left = 0;
  private static crashTick = 0;
  private static tumble = 0;
  /** 這一 tick 剛倒回（simTick 要重新取樣關卡判定的上一點，避免瞬移線段被當成穿圈） */
  static justRewound = false;

  /** 墜毀中（停住等倒回） */
  static active(): boolean {
    return CrashRewind.left > 0;
  }

  static reset(): void {
    CrashRewind.samples = [];
    CrashRewind.left = 0;
    CrashRewind.justRewound = false;
  }

  /** 這一刻允不允許墜毀 */
  static enabled(): boolean {
    return (
      flags.physics === 'real' &&
      RealOptions.inLevel() &&
      RealOptions.effective().crash &&
      flags.mode === 'manual' &&
      !flags.programRunning &&
      !droneState.returning
    );
  }

  /**
   * 下一 tick 就會用墜毀的速度摔到地上（還沒碰到，但已經低過「落地」的高度判定）。
   * 這一 tick 的關卡判定要跳過，不然摔下來的途中就被算成「落地」。
   */
  static imminent(): boolean {
    if (CrashRewind.left > 0 || !droneState.isFlying || !CrashRewind.enabled()) return false;
    const vy = droneState.velocity.y;
    // 看兩 tick 後：以墜毀速度往下，落地判定的 0.1 m 高度帶一定會在這兩 tick 內掉進地裡
    return -vy * TICK_HZ >= CrashRewind.FLOOR_MPS && droneState.position.y + 2 * vy < HOME_POSITION.y;
  }

  /** 撞擊（physics.ts 偵測到撞擊速度時呼叫）。回傳 true = 墜毀了 */
  static onImpact(speed: number, surface: ImpactSurface): boolean {
    if (CrashRewind.left > 0 || !CrashRewind.enabled()) return false;
    const limit = surface === 'floor' ? CrashRewind.FLOOR_MPS : CrashRewind.WALL_MPS;
    if (!(speed >= limit)) return false;
    CrashRewind.left = CrashRewind.FREEZE_TICKS;
    CrashRewind.crashTick = simTime.tick;
    CrashRewind.tumble = 0;
    droneState.velocity.x = droneState.velocity.y = droneState.velocity.z = 0;
    // 停在撞到的地方（摔在地上也一樣）；還算在飛，倒回後才不會被當成「落地」或結束這趟
    droneState.isFlying = true;
    droneState.isGrounded = false;
    RealFlight.cut();
    bus.emit('crash', {
      speed,
      surface,
      freezeSec: CrashRewind.FREEZE_TICKS / TICK_HZ,
      backSec: CrashRewind.BACK_TICKS / TICK_HZ,
    });
    sound('bump');
    return true;
  }

  /**
   * 每 tick 物理之前呼叫。墜毀中回傳 true（這 tick 不跑物理）；停滿就倒回。
   */
  static tick(): boolean {
    CrashRewind.justRewound = false;
    if (CrashRewind.left <= 0) return false;
    CrashRewind.left--;
    droneState.velocity.x = droneState.velocity.y = droneState.velocity.z = 0;
    // 視覺：機身翻倒（只改畫面姿態，不進 hash）
    if (CrashRewind.tumble < 1) CrashRewind.tumble += 0.12;
    const t = CrashRewind.tumble > 1 ? 1 : CrashRewind.tumble;
    droneState.attitudeRoll = 1.3 * t;
    droneState.attitudePitch = 0.4 * t;
    if (CrashRewind.left === 0) CrashRewind.rewind();
    return true;
  }

  /** 物理之後呼叫：在飛、沒墜毀、沒自動回家時記下路徑 */
  static sample(): void {
    if (CrashRewind.left > 0 || droneState.returning || !droneState.isFlying || droneState.isGrounded) return;
    if (simTime.tick % CrashRewind.SAMPLE_EVERY !== 0) return;
    const p = droneState.position;
    const list = CrashRewind.samples;
    list.push({ tick: simTime.tick, x: p.x, y: p.y, z: p.z, yaw: droneState.yaw });
    if (list.length > CrashRewind.MAX_SAMPLES) list.shift();
  }

  /** 墜毀前大約 5 秒那一點（記錄不夠就取最早的；完全沒有 = null） */
  static target(crashTick: number = CrashRewind.crashTick): Sample | null {
    const list = CrashRewind.samples;
    if (list.length === 0) return null;
    const want = crashTick - CrashRewind.BACK_TICKS;
    let pick = list[0]!;
    for (const s of list) {
      if (s.tick <= want) pick = s;
      else break;
    }
    return pick;
  }

  private static rewind(): void {
    const to = CrashRewind.target();
    const v = droneState.velocity;
    v.x = v.y = v.z = 0;
    droneState.frozen = false;
    droneState.attitudePitch = 0;
    droneState.attitudeRoll = 0;
    if (!to) {
      // 一起飛就撞：回起飛墊
      droneState.position.x = HOME_POSITION.x;
      droneState.position.y = HOME_POSITION.y;
      droneState.position.z = HOME_POSITION.z;
      droneState.isFlying = false;
      droneState.isGrounded = true;
      resetRealFlight();
      CrashRewind.samples = [];
      CrashRewind.justRewound = true;
      bus.emit('rewind', { seconds: 0 });
      return;
    }
    droneState.position.x = to.x;
    droneState.position.y = to.y;
    droneState.position.z = to.z;
    droneState.yaw = to.yaw;
    droneState.isFlying = true;
    droneState.isGrounded = false;
    RealFlight.hover();
    RealFlight.resetTrack();
    // 之後那一段（撞上去的路）丟掉，從這一點接著記
    CrashRewind.samples = CrashRewind.samples.filter((s) => s.tick <= to.tick);
    CrashRewind.justRewound = true;
    bus.emit('rewind', { seconds: Math.round(((CrashRewind.crashTick - to.tick) / TICK_HZ) * 10) / 10 });
  }
}

onDroneReset(() => CrashRewind.reset());
