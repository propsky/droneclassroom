// 真實物理的細項開關（設定 → 飛行 → 物理：真實 底下）。
// 會改變軌跡，所以錄製起點要帶、切換要記成操作（inputRecording.ts），伺服器重播才算得出同一條路。
// 關卡可以強制某些項目（LevelDef.realOptions），學生改不了。

/** 風：依關卡（關卡有寫才有）／關／微風／強風（自由練習用；固定從左前方吹來） */
export type WindChoice = 'level' | 'off' | 'light' | 'strong';

export interface RealFlightOptions {
  /** 定高輔助：油門桿 = 升降速度，放開守住高度（像空拍機）。足球依手感檔，不看這項 */
  altHold: boolean;
  /** 地面效應：貼地推力變大 */
  groundEffect: boolean;
  /** 槳流：下沉穿過自己吹下去的氣流時推力變小、機身會抖 */
  propWash: boolean;
  /** 風（只在一般關卡與大亂鬥；足球是室內） */
  wind: WindChoice;
  /** 撞太快會墜毀，1.5 秒後倒回 5 秒前接著飛（只在一般關卡的手動飛行） */
  crash: boolean;
}

export const DEFAULT_REAL_OPTIONS: Readonly<RealFlightOptions> = Object.freeze({
  altHold: false,
  groundEffect: true,
  propWash: true,
  wind: 'level',
  crash: true,
});

const WIND_CHOICES: ReadonlySet<string> = new Set(['level', 'off', 'light', 'strong']);
const BOOL_KEYS = ['altHold', 'groundEffect', 'propWash', 'crash'] as const;

/** 關卡設定的風（m/s；fromDeg：風從哪邊吹來，0 = 從正前方（-Z），順時針，90 = 從右邊） */
export interface WindDef {
  fromDeg: number;
  speed: number;
  /** 陣風幅度（m/s，選配） */
  gust?: number;
}

/** 自由練習的風：從左前方（315°）吹來 */
export const PRACTICE_WIND: Readonly<Record<'light' | 'strong', WindDef>> = Object.freeze({
  light: { fromDeg: 315, speed: 2, gust: 0.8 },
  strong: { fromDeg: 315, speed: 4.5, gust: 2 },
});

/** 補齊缺欄（舊資料、部分設定）並丟掉不認得的值 */
export function normalizeRealOptions(v: unknown): RealFlightOptions {
  const out: RealFlightOptions = { ...DEFAULT_REAL_OPTIONS };
  if (typeof v !== 'object' || v === null) return out;
  const o = v as Record<string, unknown>;
  for (const k of BOOL_KEYS) if (typeof o[k] === 'boolean') out[k] = o[k] as boolean;
  if (typeof o.wind === 'string' && WIND_CHOICES.has(o.wind)) out.wind = o.wind as WindChoice;
  return out;
}

/** 錄製裡的設定格式對不對（多的欄位不算錯） */
export function isRealOptions(v: unknown): v is RealFlightOptions {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return BOOL_KEYS.every((k) => typeof o[k] === 'boolean') && typeof o.wind === 'string' && WIND_CHOICES.has(o.wind);
}

/** 學生的設定疊上關卡強制的項目 */
export function mergeRealOptions(user: RealFlightOptions, forced?: Partial<RealFlightOptions> | null): RealFlightOptions {
  if (!forced) return user;
  const f = normalizeRealOptions({ ...user, ...forced });
  return f;
}

// =============================================================================
// 老師設定：活動（大亂鬥、足球）的物理，以及關卡編輯器的物理欄位
// =============================================================================

export type ActivityKind = 'arena' | 'soccer';
export type SoccerFeelChoice = 'beginner' | 'sim' | 'pro' | 'angle';

/**
 * 老師替某個活動設定的物理（伺服器記在房間，遲到的學生連上時補送）。
 * 寫了的欄位就鎖住、學生改不了；沒寫 = 學生自選。全部沒寫 = 不管（等於 null）。
 */
export interface ActivityPhysicsPolicy {
  /** 固定用哪一種物理 */
  physics?: 'arcade' | 'real';
  /** 真實物理細項（只在真實物理生效）。大亂鬥沒有墜毀；足球只看地面效應、槳流 */
  options?: Partial<RealFlightOptions>;
  /** 足球手感（新手／模擬／專業／無定高） */
  soccerFeel?: SoccerFeelChoice;
}

const FEELS: ReadonlySet<string> = new Set(['beginner', 'sim', 'pro', 'angle']);

/** 每個活動有意義的細項（其他的寫了也不生效，存之前就丟掉） */
export const ACTIVITY_OPTION_KEYS: Readonly<Record<ActivityKind, readonly (keyof RealFlightOptions)[]>> = Object.freeze({
  arena: ['altHold', 'groundEffect', 'propWash', 'wind'],
  soccer: ['groundEffect', 'propWash'],
});

/** 驗證、丟掉不認得的值與這個活動用不到的細項；什麼都沒鎖回 null */
export function normalizeActivityPolicy(kind: ActivityKind, v: unknown): ActivityPhysicsPolicy | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const out: ActivityPhysicsPolicy = {};
  if (o.physics === 'arcade' || o.physics === 'real') out.physics = o.physics;
  if (typeof o.options === 'object' && o.options !== null) {
    const src = o.options as Record<string, unknown>;
    const opts: Partial<RealFlightOptions> = {};
    for (const key of ACTIVITY_OPTION_KEYS[kind]) {
      const val = src[key];
      if (key === 'wind') {
        // 活動沒有「依關卡」的風
        if (val === 'off' || val === 'light' || val === 'strong') opts.wind = val;
      } else if (typeof val === 'boolean') {
        (opts as Record<string, boolean>)[key] = val;
      }
    }
    if (Object.keys(opts).length > 0) out.options = opts;
  }
  if (kind === 'soccer' && typeof o.soccerFeel === 'string' && FEELS.has(o.soccerFeel)) {
    out.soccerFeel = o.soccerFeel as SoccerFeelChoice;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** 給老師與學生看的一行摘要 */
export function describeActivityPolicy(kind: ActivityKind, p: ActivityPhysicsPolicy | null): string {
  if (!p) return '學生自選';
  const parts: string[] = [];
  if (p.physics) parts.push(p.physics === 'real' ? '真實物理' : '簡易物理');
  const o = p.options ?? {};
  const onOff = (v: boolean | undefined, name: string): void => {
    if (v !== undefined) parts.push(`${name}${v ? '開' : '關'}`);
  };
  onOff(o.altHold, '定高輔助');
  onOff(o.groundEffect, '地面效應');
  onOff(o.propWash, '槳流');
  if (o.wind) parts.push(`風${({ off: '關', light: '微風', strong: '強風', level: '依關卡' } as const)[o.wind]}`);
  if (kind === 'soccer' && p.soccerFeel) {
    parts.push(`手感${({ beginner: '新手', sim: '模擬', pro: '專業', angle: '無定高' } as const)[p.soccerFeel]}`);
  }
  return parts.length ? `鎖定：${parts.join('、')}` : '學生自選';
}

/** 關卡編輯器的物理表單（三態：學生自選／開／關） */
export type TriState = 'free' | 'on' | 'off';

export interface LevelPhysicsForm {
  /** free = 學生自選；real = 這關一定用真實物理 */
  physics: 'free' | 'real';
  altHold: TriState;
  groundEffect: TriState;
  propWash: TriState;
  crash: TriState;
  /** 這關有風 */
  windOn: boolean;
  /** 風從哪邊吹來（度，0 = 正前方，順時針） */
  windFrom: number;
  windSpeed: number;
  windGust: number;
  /** 風鎖住：學生不能把風關掉 */
  windLock: boolean;
}

export const WIND_SPEED_MAX = 8;
export const WIND_GUST_MAX = 4;

const TRI_KEYS = ['altHold', 'groundEffect', 'propWash', 'crash'] as const;

const clampNum = (v: number, lo: number, hi: number, fallback: number): number =>
  Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

export class LevelPhysicsFields {
  /** 關卡 → 表單 */
  static read(level: {
    physics?: 'real';
    realOptions?: Partial<RealFlightOptions>;
    wind?: WindDef;
  }): LevelPhysicsForm {
    const o = level.realOptions ?? {};
    const tri = (v: boolean | undefined): TriState => (v === undefined ? 'free' : v ? 'on' : 'off');
    return {
      physics: level.physics === 'real' ? 'real' : 'free',
      altHold: tri(o.altHold),
      groundEffect: tri(o.groundEffect),
      propWash: tri(o.propWash),
      crash: tri(o.crash),
      windOn: !!level.wind && level.wind.speed > 0,
      windFrom: level.wind?.fromDeg ?? 90,
      windSpeed: level.wind?.speed ?? 3,
      windGust: level.wind?.gust ?? 1,
      windLock: o.wind === 'level',
    };
  }

  /** 表單 → 關卡欄位（沒設的欄位刪掉，舊關卡保持原樣） */
  static write<T extends { physics?: 'real'; realOptions?: Partial<RealFlightOptions>; wind?: WindDef }>(
    level: T,
    form: LevelPhysicsForm,
  ): T {
    const next = { ...level };
    if (form.physics === 'real') next.physics = 'real';
    else delete next.physics;
    const opts: Partial<RealFlightOptions> = {};
    for (const key of TRI_KEYS) {
      if (form[key] !== 'free') opts[key] = form[key] === 'on';
    }
    if (form.windOn && form.windLock) opts.wind = 'level';
    if (Object.keys(opts).length > 0) next.realOptions = opts;
    else delete next.realOptions;
    if (form.windOn) {
      const speed = clampNum(form.windSpeed, 0.5, WIND_SPEED_MAX, 3);
      const gust = clampNum(form.windGust, 0, WIND_GUST_MAX, 0);
      const from = ((Math.round(clampNum(form.windFrom, -720, 720, 90)) % 360) + 360) % 360;
      next.wind = { fromDeg: from, speed, ...(gust > 0 ? { gust } : {}) };
    } else {
      delete next.wind;
    }
    return next;
  }
}
