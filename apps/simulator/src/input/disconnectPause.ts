// 搖桿斷線自動暫停（單人手動關卡）。做法參考 fpv-trainer src/input/arm-gate.ts 的「斷線就停」，本專案重寫。
//
// 斷線時桿量會歸零：街機物理會停在空中，但真實物理的油門維持在當下的值，學生也可能正在趕時間。
// 先暫停，讓學生接回搖桿或改用鍵盤，再自己按「繼續」（不自動繼續，避免接回瞬間桿量突然生效）。
// 不暫停的情況：程式模式（飛行不靠搖桿）、多人賽局與倒數中（core/pause.isPausable 已排除）。
import { bus, toast } from '../core/events';
import { flags } from '../core/droneState';
import { isPausable, pauseGame } from '../core/pause';

export type PadKind = 'gamepad' | 'ble';

export interface PauseContext {
  mode: 'manual' | 'program';
  programRunning: boolean;
  paused: boolean;
  pausable: boolean;
}

export class DisconnectPause {
  private connected: Record<PadKind, boolean> = { gamepad: false, ble: false };

  /** 記下連線狀態；只有「已連上 → 斷線」回傳 true（連線失敗、重複的斷線事件不算） */
  observe(kind: PadKind, connected: boolean): boolean {
    const was = this.connected[kind];
    this.connected[kind] = connected;
    return was && !connected;
  }

  static shouldPause(ctx: PauseContext): boolean {
    return ctx.mode === 'manual' && !ctx.programRunning && !ctx.paused && ctx.pausable;
  }
}

export function initDisconnectPause(): void {
  const watch = new DisconnectPause();
  bus.on('pad-connection', ({ kind, connected }) => {
    if (!watch.observe(kind, connected)) return;
    const ctx: PauseContext = {
      mode: flags.mode,
      programRunning: flags.programRunning,
      paused: flags.paused,
      pausable: isPausable(),
    };
    if (!DisconnectPause.shouldPause(ctx)) return;
    pauseGame();
    // 畫面上一次只顯示一則提示，斷線處理之後還會送「搖桿已斷線」：延到這一輪結束再送，學生才看得到要按「繼續」
    setTimeout(() => toast('搖桿斷線，已自動暫停。接回搖桿或改用鍵盤後，按「繼續」', 'warning'), 0);
  });
}
