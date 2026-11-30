// 真實物理的細項開關與風（設定見 @creafly/shared realFlightOptions.ts）。
// 學生的設定 + 關卡強制的項目 + 目前在什麼場次 → 這一 tick 實際生效的設定。
// 只用四則運算、Math.sqrt / floor / imul 與 detSin / detCos：風的陣風跟槳流一樣是 tick 編號的雜湊噪聲，
// 線上與伺服器重播吹的是同一陣風。
import {
  DEFAULT_REAL_OPTIONS,
  PRACTICE_WIND,
  normalizeActivityPolicy,
  type ActivityKind,
  type ActivityPhysicsPolicy,
  type FlightPhysics,
  type SoccerFeelChoice,
  detCos,
  detSin,
  mergeRealOptions,
  normalizeRealOptions,
  type LevelDef,
  type RealFlightOptions,
  type WindDef,
} from '@creafly/shared';
import { HOME_POSITION } from './droneState';
import { GameSession } from './session';

const DEG2RAD = Math.PI / 180;

let user: RealFlightOptions = { ...DEFAULT_REAL_OPTIONS };
let forced: Partial<RealFlightOptions> | null = null;
let levelWind: WindDef | null = null;
let levelForcesPhysics = false;
/** 老師替活動設定的物理（伺服器補送；null = 學生自選） */
const activity: Record<ActivityKind, ActivityPhysicsPolicy | null> = { arena: null, soccer: null };

export class RealOptions {
  /** 學生自己的設定（錄製、切換記這一份） */
  static user(): RealFlightOptions {
    return user;
  }

  static setUser(opts: RealFlightOptions): void {
    user = normalizeRealOptions(opts);
  }

  /** 載入關卡（含伺服器重播）時呼叫；離開關卡傳 null */
  static setLevel(level: LevelDef | null): void {
    forced = level?.realOptions ?? null;
    levelWind = level?.wind && level.wind.speed > 0 ? level.wind : null;
    levelForcesPhysics = level?.physics === 'real';
  }

  /** 這關一定要真實物理 */
  static levelForcesPhysics(): boolean {
    return levelForcesPhysics && RealOptions.inLevel();
  }

  /** 老師設定活動物理（ws 收到 activity_physics；格式不對當成學生自選） */
  static setActivityPolicy(kind: ActivityKind, policy: unknown): void {
    activity[kind] = normalizeActivityPolicy(kind, policy);
  }

  static activityPolicy(kind: ActivityKind): ActivityPhysicsPolicy | null {
    return activity[kind];
  }

  /** 現在在哪個活動（不在活動 = null） */
  static activityKind(): ActivityKind | null {
    const s = GameSession.active;
    if (s === 'arena') return 'arena';
    if (s === 'soccer-practice' || s === 'soccer-match') return 'soccer';
    return null;
  }

  /** 現在一定要用哪一種物理（關卡或老師鎖的）；null = 學生自選 */
  static forcedPhysics(): FlightPhysics | null {
    const kind = RealOptions.activityKind();
    if (kind) return activity[kind]?.physics ?? null;
    return RealOptions.levelForcesPhysics() ? 'real' : null;
  }

  /** 老師鎖的足球手感（不在足球、或沒鎖 = null） */
  static forcedSoccerFeel(): SoccerFeelChoice | null {
    return RealOptions.activityKind() === 'soccer' ? activity.soccer?.soccerFeel ?? null : null;
  }

  /** 關卡或老師強制了哪些細項（設定面板鎖住用） */
  static forcedKeys(): (keyof RealFlightOptions)[] {
    const kind = RealOptions.activityKind();
    if (kind) return Object.keys(activity[kind]?.options ?? {}) as (keyof RealFlightOptions)[];
    if (!forced || !RealOptions.inLevel()) return [];
    return Object.keys(forced) as (keyof RealFlightOptions)[];
  }

  /** 關卡有沒有寫風 */
  static levelHasWind(): boolean {
    return !!levelWind && RealOptions.inLevel();
  }

  static inLevel(): boolean {
    const s = GameSession.active;
    return s === 'level' || s === 'idle';
  }

  /** 這一 tick 實際生效的設定 */
  static effective(): RealFlightOptions {
    const s = GameSession.active;
    if (s === 'soccer-practice' || s === 'soccer-match') {
      // 足球：定高看手感檔，室內沒風，墜機有自己的規則；老師可鎖地面效應、槳流
      return { ...mergeRealOptions(user, activity.soccer?.options), altHold: false, wind: 'off', crash: false };
    }
    if (s === 'arena') {
      const o = mergeRealOptions(user, activity.arena?.options);
      return { ...o, crash: false, wind: o.wind === 'level' ? 'off' : o.wind };
    }
    return mergeRealOptions(user, forced);
  }

  /** 現在吹的是哪一種風（沒有風 = null） */
  static wind(): WindDef | null {
    const w = RealOptions.effective().wind;
    if (w === 'off') return null;
    if (w === 'level') return RealOptions.inLevel() ? levelWind : null;
    return PRACTICE_WIND[w];
  }

  /**
   * 某一 tick、某個高度的風速（m/s，世界座標）。平均風 + 陣風；離地越近風越弱（地面摩擦），
   * 起飛墊上方 0.5 公尺約 6 成，2 公尺以上全速。
   */
  static windAt(tick: number, y: number, out: { x: number; z: number }): { x: number; z: number } {
    const w = RealOptions.wind();
    if (!w) {
      out.x = 0;
      out.z = 0;
      return out;
    }
    const th = w.fromDeg * DEG2RAD;
    // 從 fromDeg 吹來 → 往反方向吹。正前方 = -Z，順時針 90° = +X（往右）
    const dx = detSin(th);
    const dz = -detCos(th);
    const g = w.gust ?? 0;
    const along = w.speed + g * RealOptions.gustNoise(tick, 0);
    const across = g * 0.5 * RealOptions.gustNoise(tick, 1);
    let k = 0.55 + 0.25 * (y - HOME_POSITION.y);
    if (k < 0.55) k = 0.55;
    else if (k > 1) k = 1;
    // 風往 (−dx, −dz) 吹；側向分量垂直於它
    out.x = (-dx * along + dz * across) * k;
    out.z = (-dz * along - dx * across) * k;
    return out;
  }

  /** 陣風噪聲：約 1.5 秒一個起伏、平滑內插，平均 0、約 ±1（純整數雜湊，各引擎一致） */
  static gustNoise(tick: number, axis: number): number {
    const span = 90;
    const k = Math.floor(tick / span);
    let f = (tick - k * span) / span;
    f = f * f * (3 - 2 * f);
    const a = RealOptions.hash(k, axis);
    const b = RealOptions.hash(k + 1, axis);
    return a + (b - a) * f;
  }

  private static hash(k: number, axis: number): number {
    let h = Math.imul(k ^ 0x27d4eb2d, 0x165667b1) ^ Math.imul(axis + 7, 0x9e3779b1);
    h ^= h >>> 15;
    h = Math.imul(h, 0x85ebca77);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae3d);
    h ^= h >>> 16;
    return ((h >>> 0) / 4294967295) * 2 - 1;
  }
}
