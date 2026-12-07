// 握法（Mode 1 日本手／Mode 2 美國手／Mode 3 中國手）。概念參考 fpv-trainer 的 stick mode 設定，本專案重寫。
//
// 這裡的握法只管「說明」和「一般手把的預設對應」，不直接改飛行：
// - 遙控器（EdgeTX 等）的握法在遙控器上設定，USB 送出來的是通道，不是哪一手；要靠「通道對應」逐步指定。
// - 一般手把（Xbox 類）左右兩根桿的裝置軸固定，所以每種握法有一組固定的預設對應，在通道對應表按「套用」才寫進設定。
// - 藍牙 pyController 硬體固定 Mode 2（bleDecode.ts），不受這裡影響。
// - 畫面虛擬搖桿維持 Mode 2（要不要跟著換、老師要不要鎖定，另外決定）。
// 預設 Mode 2，與改動前相同。
import type { StickFn } from './calibration';

export type StickMode = 1 | 2 | 3;

export interface StickPlace {
  hand: 'left' | 'right';
  dir: 'updown' | 'leftright';
}

export interface ModePrefStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** 標準手把：左桿 X/Y = 裝置軸 0/1，右桿 X/Y = 裝置軸 2/3 */
const LEFT_X = 0;
const LEFT_Y = 1;
const RIGHT_X = 2;
const RIGHT_Y = 3;

const PLACES: Record<StickMode, Record<StickFn, StickPlace>> = {
  1: {
    pitch: { hand: 'left', dir: 'updown' },
    yaw: { hand: 'left', dir: 'leftright' },
    throttle: { hand: 'right', dir: 'updown' },
    roll: { hand: 'right', dir: 'leftright' },
  },
  2: {
    throttle: { hand: 'left', dir: 'updown' },
    yaw: { hand: 'left', dir: 'leftright' },
    pitch: { hand: 'right', dir: 'updown' },
    roll: { hand: 'right', dir: 'leftright' },
  },
  3: {
    pitch: { hand: 'left', dir: 'updown' },
    roll: { hand: 'left', dir: 'leftright' },
    throttle: { hand: 'right', dir: 'updown' },
    yaw: { hand: 'right', dir: 'leftright' },
  },
};

export class StickModePreference {
  static readonly STORAGE_KEY = 'creafly_stick_mode';
  static readonly DEFAULT: StickMode = 2;
  static readonly ALL: readonly StickMode[] = [1, 2, 3];

  private static value: StickMode = StickModePreference.DEFAULT;

  static get(): StickMode {
    return StickModePreference.value;
  }

  static set(mode: StickMode): void {
    StickModePreference.value = mode;
  }

  /** 只認 1、2、3；其他（含舊資料、亂打的字）都當預設 Mode 2 */
  static parse(raw: unknown): StickMode {
    const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw.trim()) : Number.NaN;
    return n === 1 || n === 2 || n === 3 ? n : StickModePreference.DEFAULT;
  }

  static name(mode: StickMode): string {
    return mode === 1 ? '日本手' : mode === 3 ? '中國手' : '美國手';
  }

  static label(mode: StickMode): string {
    return `Mode ${mode}（${StickModePreference.name(mode)}）`;
  }

  static place(mode: StickMode, fn: StickFn): StickPlace {
    return PLACES[mode][fn];
  }

  /** 例：「左手上下」 */
  static placeText(mode: StickMode, fn: StickFn): string {
    const p = PLACES[mode][fn];
    return `${p.hand === 'left' ? '左手' : '右手'}${p.dir === 'updown' ? '上下' : '左右'}`;
  }

  /** 例：「左手油門／偏航，右手俯仰／橫滾」 */
  static summary(mode: StickMode): string {
    const names: Record<StickFn, string> = { throttle: '油門', yaw: '偏航', pitch: '俯仰', roll: '橫滾' };
    const side = (hand: 'left' | 'right'): string => {
      const fns = (Object.keys(PLACES[mode]) as StickFn[]).filter((fn) => PLACES[mode][fn].hand === hand);
      // 上下在前、左右在後，和遙控器說明書的寫法一樣
      fns.sort((a, b) => (PLACES[mode][a].dir === 'updown' ? 0 : 1) - (PLACES[mode][b].dir === 'updown' ? 0 : 1));
      return fns.map((fn) => names[fn]).join('／');
    };
    return `左手${side('left')}，右手${side('right')}`;
  }

  /** 一般手把在這種握法下的裝置軸對應 */
  static gamepadAxes(mode: StickMode): Record<StickFn, number> {
    const out = {} as Record<StickFn, number>;
    for (const fn of Object.keys(PLACES[mode]) as StickFn[]) {
      const p = PLACES[mode][fn];
      out[fn] = p.hand === 'left' ? (p.dir === 'updown' ? LEFT_Y : LEFT_X) : p.dir === 'updown' ? RIGHT_Y : RIGHT_X;
    }
    return out;
  }

  /** 設定裡的軸剛好是某一種握法的手把預設 → 回傳那種握法；其他（遙控器、自訂）回傳 null */
  static matchGamepadAxes(axes: Record<StickFn, number>): StickMode | null {
    for (const mode of StickModePreference.ALL) {
      const want = StickModePreference.gamepadAxes(mode);
      if (want.throttle === axes.throttle && want.yaw === axes.yaw && want.pitch === axes.pitch && want.roll === axes.roll) {
        return mode;
      }
    }
    return null;
  }

  /**
   * 操作說明要畫哪一種握法：
   * 藍牙 pyController 固定 Mode 2；實體搖桿的軸剛好是某種握法的手把預設，就照那一種（這是實際飛行的對應）；
   * 其他（遙控器、逐步指定過的）照學生選的握法。
   */
  static forHelp(opts: { gamepad: boolean; ble: boolean; axes: Record<StickFn, number>; preferred: StickMode }): StickMode {
    if (!opts.gamepad && opts.ble) return 2;
    return StickModePreference.matchGamepadAxes(opts.axes) ?? opts.preferred;
  }

  /**
   * 操作說明卡的搖桿列（實體搖桿那張）。前後、左右在同一手就合成一列「前後左右」，和原本的 Mode 2 說明一樣。
   */
  static helpRows(mode: StickMode): { key: string; fn: 'throttle' | 'yaw' | 'move' | 'pitch' | 'roll' }[] {
    const stick = (fn: StickFn): string => (PLACES[mode][fn].hand === 'left' ? '左桿' : '右桿');
    const arrow = (fn: StickFn): string => (PLACES[mode][fn].dir === 'updown' ? '↕' : '↔');
    const rows: { key: string; fn: 'throttle' | 'yaw' | 'move' | 'pitch' | 'roll' }[] = [
      { key: `${stick('throttle')} ${arrow('throttle')}`, fn: 'throttle' },
      { key: `${stick('yaw')} ${arrow('yaw')}`, fn: 'yaw' },
    ];
    if (PLACES[mode].pitch.hand === PLACES[mode].roll.hand) {
      rows.push({ key: stick('pitch'), fn: 'move' });
    } else {
      rows.push({ key: `${stick('pitch')} ${arrow('pitch')}`, fn: 'pitch' });
      rows.push({ key: `${stick('roll')} ${arrow('roll')}`, fn: 'roll' });
    }
    return rows;
  }

  static read(store: ModePrefStore | null | undefined): StickMode {
    if (!store) return StickModePreference.DEFAULT;
    try {
      return StickModePreference.parse(store.getItem(StickModePreference.STORAGE_KEY));
    } catch {
      return StickModePreference.DEFAULT;
    }
  }

  static write(store: ModePrefStore | null | undefined, mode: StickMode): void {
    if (!store) return;
    try {
      store.setItem(StickModePreference.STORAGE_KEY, String(mode));
    } catch {
      /* 無痕模式記不住，這一場仍用記憶體裡的值 */
    }
  }

  static hydrate(store: ModePrefStore | null | undefined): void {
    StickModePreference.set(StickModePreference.read(store));
  }

  static browserStore(): ModePrefStore | null {
    try {
      if (typeof localStorage === 'undefined') return null;
      return localStorage;
    } catch {
      return null;
    }
  }
}
