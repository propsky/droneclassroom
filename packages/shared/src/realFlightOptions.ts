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
