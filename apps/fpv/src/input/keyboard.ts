import type { UiKey } from '../i18n/i18n';
import type { ControlFrame } from './types';

/** Keys shown in the help card (same layout as common browser FPV sims). */
export const KEY_HELP: readonly [keys: string, action: UiKey][] = [
  ['W S', 'keys.throttle'],
  ['A D', 'keys.yaw'],
  ['↑ ↓ ← →', 'keys.pitchRoll'],
  ['Space', 'keys.arm'],
  ['T', 'keys.turtle'],
  ['R', 'keys.reset'],
  ['P', 'keys.pause'],
  ['C', 'keys.view'],
  ['M', 'keys.flightMode'],
  ['L', 'keys.layout'],
  ['1–3', 'keys.modes'],
];

const HANDLED = new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyT']);
const THROTTLE_PER_S = 0.5; // W/S move the throttle 50 % per second; it stays where it is left
const STICK_RISE_PER_S = 4; // arrows reach full stick in 250 ms
const STICK_RETURN_PER_S = 8; // and spring back to centre in 125 ms

const approach = (v: number, target: number, maxStep: number) =>
  v < target ? Math.min(target, v + maxStep) : Math.max(target, v - maxStep);

/** Keyboard fallback sticks. Pure state: the app forwards key codes and asks for a frame. */
export class KeyboardSticks {
  private readonly down = new Set<string>();
  private throttle = 0;
  private sticks = { roll: 0, pitch: 0, yaw: 0 };
  private arm = false;
  private turtle = false; // CREAFLY：T 切換翻龜（像遙控器上的開關）
  private armFrame = false; // CREAFLY：剛按 Space arm，下一幀油門維持 0
  private last: number | null = null;

  static handles(code: string): boolean {
    return HANDLED.has(code);
  }

  /**
   * Space toggles arm once per press (key repeat ignored).
   * CREAFLY：鍵盤 arm 時先把油門歸零。原版要求油門 < 5% 才能 arm，先按了 W 的學生會被拒絕，
   * 還得 S 拉到底、Space 按兩次（先關再開）才飛得起來。遙控器的 arm 規則不變（arm-gate.ts）。
   */
  keyDown(code: string): void {
    if (code === 'Space' && !this.down.has(code)) {
      this.arm = !this.arm;
      if (this.arm) {
        this.throttle = 0;
        this.armFrame = true; // 下一幀固定油門 0：幀率低時緊接著按 W，也不會在 arm 那一刻就超過 5% 被擋
      }
    }
    if (code === 'KeyT' && !this.down.has(code)) this.turtle = !this.turtle;
    if (HANDLED.has(code)) this.down.add(code);
  }

  keyUp(code: string): void {
    this.down.delete(code);
  }

  /** Page lost focus: let go of everything and disarm. */
  releaseAll(): void {
    this.down.clear();
    this.arm = false;
  }

  frame(now: number): ControlFrame {
    const dt = this.last === null ? 0 : Math.min(0.25, (now - this.last) / 1000); // same stall cap as the app
    this.last = now;
    const held = (code: string) => (this.down.has(code) ? 1 : 0);
    if (this.armFrame) this.armFrame = false; // CREAFLY：arm 那一幀不累加油門（arm gate 才看得到 0）
    else this.throttle = Math.max(0, Math.min(1, this.throttle + (held('KeyW') - held('KeyS')) * THROTTLE_PER_S * dt));
    const targets = {
      roll: held('ArrowRight') - held('ArrowLeft'),
      pitch: held('ArrowUp') - held('ArrowDown'),
      yaw: held('KeyD') - held('KeyA'),
    };
    for (const k of ['roll', 'pitch', 'yaw'] as const) {
      const rate = targets[k] === 0 ? STICK_RETURN_PER_S : STICK_RISE_PER_S;
      this.sticks[k] = approach(this.sticks[k], targets[k], rate * dt);
    }
    return { t: now, ...this.sticks, throttle: this.throttle, arm: this.arm, mode: 'acro', turtle: this.turtle };
  }
}
