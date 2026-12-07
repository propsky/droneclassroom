// 搖桿連線診斷：更新頻率的說明文字、給老師複製回報的診斷資訊（純函式，零 DOM）。
// 診斷內容參考 fpv-trainer tools/usb-test.html（MIT，Copyright (c) 2026 Adison Wu），本專案重寫。
import { DeviceModel } from './deviceModel';
import { RateMeter, type RateReading } from './rateMeter';

export interface PadReportInput {
  userAgent: string;
  /** 瀏覽器回報的 Gamepad.id；null = 目前沒有實體搖桿 */
  id: string | null;
  /** Gamepad.mapping（'standard' 或空字串） */
  mapping: string;
  axes: number;
  buttons: number;
  rate: RateReading | null;
  /** 已連線的藍牙搖桿名稱；null = 沒有藍牙搖桿 */
  ble: string | null;
  /** 報告產生時間（ISO 字串，由呼叫端提供以便測試） */
  at: string;
}

export class PadDiagnostics {
  /** 設定面板上的更新頻率說明 */
  static rateText(r: RateReading | null): string {
    if (!r) return '持續轉動搖桿以量測更新頻率';
    const hz = Math.round(r.hz);
    const ms = r.meanIntervalMs.toFixed(1);
    switch (r.verdict) {
      case 'unknown':
        return `電腦忙碌，量不準（至少約 ${hz} Hz）；關掉其他分頁或程式後再看一次`;
      case 'slow':
        return (
          `更新頻率約 ${hz} Hz（每 ${ms} ms 一筆）：偏慢，低於 ${RateMeter.SLOW_BELOW_HZ} Hz，動作可能一格一格。` +
          '請持續大幅轉動搖桿再看一次，仍偏慢才是遙控器或連線的問題'
        );
      case 'ok':
        return r.atLeast ? `更新頻率至少約 ${hz} Hz（已到本頁量測上限）：足夠` : `更新頻率約 ${hz} Hz（每 ${ms} ms 一筆）：足夠`;
    }
  }

  /** 診斷報告裡的頻率欄位 */
  private static rateField(r: RateReading | null): string {
    if (!r) return '未量到';
    const hz = Math.round(r.hz);
    if (r.atLeast) return `至少約 ${hz} Hz（受本頁取樣限制${r.verdict === 'unknown' ? '，電腦忙碌量不準' : ''}）`;
    return `約 ${hz} Hz（平均每 ${r.meanIntervalMs.toFixed(1)} ms）${r.verdict === 'slow' ? '，偏慢' : ''}`;
  }

  /** 已連線但沒有回報任何軸：多半是遙控器 USB Joystick 設定的問題 */
  static hasNoAxes(axes: number, connected: boolean): boolean {
    return connected && axes === 0;
  }

  /** 純文字診斷資訊，老師可以整段複製回報 */
  static report(input: PadReportInput): string {
    const lines = [`時間：${input.at}`, `瀏覽器：${input.userAgent}`];
    if (input.ble !== null) lines.push(`藍牙搖桿：已連線（${input.ble || '未命名'}）`);
    if (input.id === null) {
      lines.push('USB／系統搖桿：未偵測到（請先動一下搖桿或按任意鍵）');
      return lines.join('\n');
    }
    lines.push(
      `搖桿名稱：${DeviceModel.displayName(input.id)}`,
      `原始 id：${input.id}`,
      `USB 型號：${DeviceModel.modelOf(input.id) ?? '瀏覽器未提供'}`,
      `mapping：${input.mapping ? input.mapping : '（非標準）'}`,
      `軸數：${input.axes}　按鈕數：${input.buttons}`,
      `更新頻率：${PadDiagnostics.rateField(input.rate)}`,
    );
    if (PadDiagnostics.hasNoAxes(input.axes, true)) {
      lines.push('注意：沒有回報任何軸，只有按鈕');
    }
    return lines.join('\n');
  }
}
