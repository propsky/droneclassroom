// 遙控器開關／按鈕綁定「暫停」。概念參考 fpv-trainer 的 pause 通道，本專案重寫。
//
// - 開關（軸）：撥到指定時撥的那一邊＝暫停，撥回來＝繼續。看的是「撥動那一下」，不是位置：
//   開關一直停在暫停那邊，學生按畫面上的「繼續」也不會馬上又被暫停。
// - 按鈕：按一下暫停，再按一下繼續。
// - 剛接上、剛換設定、校正中：先記下目前位置，不觸發（避免開關本來就在暫停那邊，一接上就暫停）。
// 能不能暫停照 core/pause.isPausable：多人賽、倒數中、還沒按開始都不會暫停。
import type { PadSnapshot } from './calibration';

export type PauseBinding =
  | { kind: 'button'; index: number }
  /** at = 門檻；above = 數值大於門檻那邊是「暫停」 */
  | { kind: 'axis'; index: number; at: number; above: boolean };

export type PauseEdge = 'toggle' | 'pause' | 'resume';

export class PauseSwitch {
  /** 開關在門檻附近時不改判斷，免得雜訊來回觸發 */
  static readonly HYSTERESIS = 0.05;

  /** 指定時：開關從 base 撥到 moved，門檻取兩者中間，撥過去那邊是「暫停」 */
  static fromAxisMove(index: number, base: number, moved: number): PauseBinding {
    return { kind: 'axis', index, at: (base + moved) / 2, above: moved > base };
  }

  /** 按反向：暫停和繼續的位置對調 */
  static flipped(binding: PauseBinding): PauseBinding {
    return binding.kind === 'axis' ? { ...binding, above: !binding.above } : binding;
  }

  static describe(binding: PauseBinding): string {
    return binding.kind === 'button' ? `按鈕 ${binding.index}` : `裝置軸 ${binding.index + 1}（CH${binding.index + 1}）`;
  }

  /** 這一刻是不是在「暫停」那邊；讀不到值回傳 null。prev 用來處理門檻附近的遲滯 */
  static isOn(binding: PauseBinding, snap: Pick<PadSnapshot, 'axes' | 'buttons'>, prev: boolean | null): boolean | null {
    if (binding.kind === 'button') {
      const pressed = snap.buttons[binding.index];
      return pressed === undefined ? null : !!pressed;
    }
    const raw = snap.axes[binding.index];
    if (raw === undefined || !Number.isFinite(raw)) return null;
    const signed = binding.above ? raw - binding.at : binding.at - raw;
    if (signed > PauseSwitch.HYSTERESIS) return true;
    if (signed < -PauseSwitch.HYSTERESIS) return false;
    return prev ?? signed > 0;
  }

  private last: boolean | null = null;
  private key = '';

  /** 斷線、校正中呼叫：下一次看到的位置只當起點 */
  reset(): void {
    this.last = null;
    this.key = '';
  }

  /** 每 tick 呼叫一次；回傳這一拍要做的事 */
  next(binding: PauseBinding | null | undefined, snap: PadSnapshot): PauseEdge | null {
    if (!binding || !snap.connected) {
      this.reset();
      return null;
    }
    const key = JSON.stringify(binding);
    if (key !== this.key) {
      this.key = key;
      this.last = null;
    }
    const on = PauseSwitch.isOn(binding, snap, this.last);
    if (on === null) return null;
    const was = this.last;
    this.last = on;
    if (was === null || was === on) return null;
    if (binding.kind === 'button') return on ? 'toggle' : null;
    return on ? 'pause' : 'resume';
  }

  /** 撥動要變成什麼動作：已經是那個狀態、或現在不能暫停，就什麼都不做 */
  static decide(edge: PauseEdge, ctx: { paused: boolean; pausable: boolean }): 'pause' | 'resume' | null {
    if (edge === 'resume' || (edge === 'toggle' && ctx.paused)) return ctx.paused ? 'resume' : null;
    return !ctx.paused && ctx.pausable ? 'pause' : null;
  }
}
