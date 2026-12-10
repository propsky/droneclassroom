import type { Vec3 } from '../math/vec3';
import type { FlightSample } from '../sim/sample';
import { throughGate, type Gate } from './course';

/** CREAFLY：穿門計時給畫面看的狀態。時間都是模擬時間（ms）。 */
export interface RaceView {
  gates: number;
  next: number; // 下一道要穿的門（0＝起終點）
  lapStart: number | null; // 這一圈開始的時間；null＝還沒穿過起終點（或摔了、落地了，這圈作廢）
  laps: readonly number[]; // 這次（按 R 之前）完成的每一圈
  /** 剛完成一圈或作廢的那一刻，給畫面閃一下。 */
  event: { t: number; kind: 'lap' | 'void' } | null;
}

/**
 * 每個物理步餵一個樣本：看上一個位置到這個位置有沒有穿過「下一道門」。起終點開始計時；照順序穿完再穿起終點＝一圈，
 * 接著下一圈。摔機或落地，這一圈作廢，要再穿一次起終點重新開始。純粹看樣本，所以回放算出來的一樣。
 */
export class RaceTracker {
  private prev: Vec3 | null = null;
  private state: RaceView;

  constructor(private readonly course: readonly Gate[]) {
    this.state = { gates: course.length, next: 0, lapStart: null, laps: [], event: null };
  }

  get view(): RaceView {
    return this.state;
  }

  feed(s: FlightSample): void {
    const pos = s.state.pos;
    const from = this.prev;
    this.prev = pos;
    const st = this.state;
    if (s.state.crashed || s.state.landed) {
      if (st.lapStart !== null) this.state = { ...st, next: 0, lapStart: null, event: { t: s.t, kind: 'void' } };
      return;
    }
    if (!from || !throughGate(from, pos, this.course[st.next]!)) return;
    if (st.next !== 0) {
      this.state = { ...st, next: (st.next + 1) % st.gates };
      return;
    }
    // 起終點：第一次是開始計時，之後是完成一圈
    const laps = st.lapStart === null ? st.laps : [...st.laps, s.t - st.lapStart];
    this.state = { ...st, next: 1 % st.gates, lapStart: s.t, laps, event: st.lapStart === null ? st.event : { t: s.t, kind: 'lap' } };
  }
}

/** 一串圈速裡最快的（沒有＝null）。 */
export const bestLap = (laps: readonly number[]): number | null => (laps.length ? Math.min(...laps) : null);

/** 圈速顯示：秒，兩位小數（超過一分鐘用 m:ss.ss）。 */
export function lapText(ms: number): string {
  const s = ms / 1000;
  if (s < 60) return s.toFixed(2);
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`;
}
