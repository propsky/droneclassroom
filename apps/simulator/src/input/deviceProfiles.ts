// 每支搖桿各存一份校正（以瀏覽器的 Gamepad.id 當 key）。純邏輯，storage 由呼叫端注入。
// 做法參考 fpv-trainer src/input/profile-store.ts（MIT，Copyright (c) 2026 Adison Wu），本專案重寫。
//
// 和舊的單一存檔（creafly_gamepad_calib）並存，舊的那份當「沒有自己設定的搖桿」的預設：
// - 每次儲存：舊的那份照寫（行為和以前一樣），目前的搖桿另存一份。
// - 接上搖桿：有自己那份就套用；沒有就用舊的那份（= 以前的行為）。
// 注意：同款搖桿在瀏覽器裡的 id 完全相同，所以實際上是「每種型號一份」；
// 同一支搖桿在 Chrome 和 Firefox 的 id 格式不同，會各存一份。

export interface KeyValueStore {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type ProfileLoad<T> =
  | { status: 'none' }
  | { status: 'ok'; config: T }
  | { status: 'invalid'; backupKey: string };

export class DeviceProfiles<T> {
  static readonly PREFIX = 'creafly_gamepad_calib:';
  static readonly BACKUP_SUFFIX = '.invalid';

  constructor(
    private readonly store: KeyValueStore,
    /** 把 JSON.parse 的結果驗成設定；讀不懂回傳 null（同舊存檔的 GamepadConfigStore.fromUnknown） */
    private readonly parse: (raw: unknown) => T | null,
  ) {}

  static key(deviceId: string): string {
    return DeviceProfiles.PREFIX + deviceId;
  }

  /** 讀這支搖桿的設定。讀不懂時先把原文另存到 `<key>.invalid`，不刪原資料 */
  load(deviceId: string): ProfileLoad<T> {
    if (!deviceId) return { status: 'none' };
    const key = DeviceProfiles.key(deviceId);
    const text = this.store.getItem(key);
    if (text === null) return { status: 'none' };
    let config: T | null = null;
    try {
      config = this.parse(JSON.parse(text));
    } catch {
      config = null;
    }
    if (config !== null) return { status: 'ok', config };
    const backupKey = key + DeviceProfiles.BACKUP_SUFFIX;
    this.store.setItem(backupKey, text);
    return { status: 'invalid', backupKey };
  }

  save(deviceId: string, config: T): void {
    if (!deviceId) return;
    this.store.setItem(DeviceProfiles.key(deviceId), JSON.stringify(config));
  }

  /** 刪掉所有搖桿各自的設定（「重置所有搖桿設定」用）；讀不懂的備份留著。回傳刪掉幾份 */
  clearAll(): number {
    const keys: string[] = [];
    for (let i = 0; i < this.store.length; i++) {
      const k = this.store.key(i);
      if (k && k.startsWith(DeviceProfiles.PREFIX) && !k.endsWith(DeviceProfiles.BACKUP_SUFFIX)) keys.push(k);
    }
    // 先收集再刪：邊走邊刪會讓 index 位移而漏掉
    for (const k of keys) this.store.removeItem(k);
    return keys.length;
  }
}
