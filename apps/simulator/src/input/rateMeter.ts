// 量測搖桿實際送新資料的頻率（不是我們讀取的頻率）。純邏輯，時間由呼叫端注入。
// 做法參考 fpv-trainer src/input/rate-meter.ts（MIT，Copyright (c) 2026 Adison Wu），本專案重寫，
// 另外加上「取樣頻率」的判斷，避免把網頁取樣慢誤判成裝置慢。
//
// 只有 Gamepad.timestamp 改變才算一筆新資料。搖桿不動時很多裝置不送資料，
// 所以間隔超過 IDLE_GAP_MS 的空檔當成「沒在動」，不算進平均。
//
// 量得到的上限是我們自己的取樣頻率：設定面板開著時每 4ms 取樣一次，但頁面在畫 3D 時
// 計時器常被拖到 10～20ms 才跑一次。裝置比取樣快時，每次取樣都看到新資料，
// 量到的就只是取樣頻率 → 這時只能說「至少這麼快」（atLeast），不能說偏慢。

export type RateVerdict = 'ok' | 'slow' | 'unknown';

export interface RateReading {
  /** 兩筆新資料之間的平均間隔（ms） */
  meanIntervalMs: number;
  hz: number;
  /** 量到的是取樣上限：裝置至少這麼快，實際可能更快 */
  atLeast: boolean;
  /**
   * ok：足夠；slow：裝置確實比 SLOW_BELOW_HZ 慢；
   * unknown：取樣本身就比 SLOW_BELOW_HZ 慢（電腦太忙），無法判斷
   */
  verdict: RateVerdict;
}

export class RateMeter {
  /** 只看最近 3 秒 */
  static readonly WINDOW_MS = 3000;
  /** 超過這個間隔視為搖桿靜止（或計時器暫停），不算進平均 */
  static readonly IDLE_GAP_MS = 250;
  /** 至少要這麼多個間隔才回報，避免剛開始動就下結論 */
  static readonly MIN_GAPS = 5;
  /**
   * 模擬每秒 60 次（core 固定時步）。低於 50Hz 時，相鄰兩次模擬常拿到同一筆桿量，
   * 動作會一格一格。60Hz 的裝置量起來會在 60 上下跳動，所以門檻放在 50 而不是 60。
   */
  static readonly SLOW_BELOW_HZ = 50;
  /**
   * 裝置間隔不到取樣間隔的 1.5 倍 → 幾乎每次取樣都有新資料 → 量到的是取樣上限。
   * 裝置真的比取樣慢時，間隔至少是取樣的 2 倍左右，兩者分得開。
   */
  static readonly LIMIT_RATIO = 1.5;
  /** 陣列上限，防止長時間沒人讀 reading() 時一直長大 */
  private static readonly MAX_POINTS = 2000;

  private arrivals: number[] = [];
  private samples: number[] = [];
  private lastDeviceT: number | null = null;

  /** 每次取樣都呼叫；裝置時間戳沒變就只算一次取樣，不算新資料 */
  observe(deviceT: number, now: number): void {
    if (!Number.isFinite(deviceT) || !Number.isFinite(now)) return;
    RateMeter.push(this.samples, now);
    if (deviceT === this.lastDeviceT) return;
    this.lastDeviceT = deviceT;
    RateMeter.push(this.arrivals, now);
  }

  reset(): void {
    this.arrivals = [];
    this.samples = [];
    this.lastDeviceT = null;
  }

  /** 視窗內動態資料不夠時回傳 null（請使用者持續轉動搖桿） */
  reading(now: number): RateReading | null {
    this.arrivals = this.arrivals.filter((t) => now - t < RateMeter.WINDOW_MS);
    this.samples = this.samples.filter((t) => now - t < RateMeter.WINDOW_MS);
    const device = RateMeter.meanGap(this.arrivals);
    const sampling = RateMeter.meanGap(this.samples);
    if (device === null || sampling === null) return null;
    const hz = 1000 / device;
    const atLeast = device <= sampling * RateMeter.LIMIT_RATIO;
    const fastEnough = hz >= RateMeter.SLOW_BELOW_HZ;
    const verdict: RateVerdict = fastEnough ? 'ok' : atLeast ? 'unknown' : 'slow';
    return { meanIntervalMs: device, hz, atLeast, verdict };
  }

  /** 相鄰時間的平均間隔，只算 0 < gap ≤ IDLE_GAP_MS；不夠 MIN_GAPS 個回傳 null */
  private static meanGap(times: readonly number[]): number | null {
    let sum = 0;
    let n = 0;
    for (let i = 1; i < times.length; i++) {
      const gap = times[i]! - times[i - 1]!;
      if (gap > 0 && gap <= RateMeter.IDLE_GAP_MS) {
        sum += gap;
        n++;
      }
    }
    return n >= RateMeter.MIN_GAPS ? sum / n : null;
  }

  private static push(list: number[], t: number): void {
    list.push(t);
    if (list.length > RateMeter.MAX_POINTS) list.splice(0, list.length - RateMeter.MAX_POINTS);
  }
}
