import { describe, expect, it } from 'vitest';
import { RateMeter } from './rateMeter';

/**
 * 每 sampleMs 取樣一次，裝置每 deviceMs 換一次時間戳（裝置的更新頻率），
 * 從 start 跑到 start + durationMs，回傳最後一次取樣的時間。
 */
function run(m: RateMeter, opts: { sampleMs: number; deviceMs: number; durationMs: number; start?: number }): number {
  const start = opts.start ?? 0;
  let now = start;
  for (; now <= start + opts.durationMs; now += opts.sampleMs) {
    m.observe(Math.floor(now / opts.deviceMs), now);
  }
  return now - opts.sampleMs;
}

describe('RateMeter', () => {
  it('資料不夠時回傳 null', () => {
    const m = new RateMeter();
    const last = run(m, { sampleMs: 4, deviceMs: 10, durationMs: 30 });
    expect(m.reading(last)).toBeNull();
  });

  it('取樣比裝置快：量到裝置本身的頻率', () => {
    const m = new RateMeter();
    const last = run(m, { sampleMs: 4, deviceMs: 10, durationMs: 1000 });
    const r = m.reading(last)!;
    expect(r.hz).toBeGreaterThan(95);
    expect(r.hz).toBeLessThan(105);
    expect(r.atLeast).toBe(false);
    expect(r.verdict).toBe('ok');
  });

  it('裝置確實慢（25Hz）時判為偏慢', () => {
    const m = new RateMeter();
    const last = run(m, { sampleMs: 4, deviceMs: 40, durationMs: 1000 });
    const r = m.reading(last)!;
    expect(r.hz).toBeCloseTo(25, 0);
    expect(r.atLeast).toBe(false);
    expect(r.verdict).toBe('slow');
  });

  it('剛好 50Hz 不算慢', () => {
    const m = new RateMeter();
    const last = run(m, { sampleMs: 4, deviceMs: 20, durationMs: 1000 });
    const r = m.reading(last)!;
    expect(r.hz).toBeCloseTo(50, 0);
    expect(r.verdict).toBe('ok');
  });

  it('取樣被拖慢（20ms）、裝置很快（10ms）：只說至少 50Hz，不誤判偏慢', () => {
    const m = new RateMeter();
    const last = run(m, { sampleMs: 20, deviceMs: 10, durationMs: 1000 });
    const r = m.reading(last)!;
    expect(r.atLeast).toBe(true);
    expect(r.hz).toBeCloseTo(50, 0);
    expect(r.verdict).toBe('ok');
  });

  it('取樣本身比 50Hz 慢、裝置很快：判為量不準，不是偏慢', () => {
    const m = new RateMeter();
    const last = run(m, { sampleMs: 40, deviceMs: 4, durationMs: 2000 });
    const r = m.reading(last)!;
    expect(r.atLeast).toBe(true);
    expect(r.verdict).toBe('unknown');
  });

  it('取樣 20ms、裝置 40ms：分得出裝置比取樣慢，判為偏慢', () => {
    const m = new RateMeter();
    const last = run(m, { sampleMs: 20, deviceMs: 40, durationMs: 2000 });
    const r = m.reading(last)!;
    expect(r.atLeast).toBe(false);
    expect(r.verdict).toBe('slow');
  });

  it('搖桿靜止的長空檔不拉低頻率', () => {
    const m = new RateMeter();
    let last = run(m, { sampleMs: 4, deviceMs: 10, durationMs: 200 });
    // 停 1 秒：繼續取樣，但時間戳不變
    const still = Math.floor(last / 10);
    for (let now = last + 4; now < last + 1000; now += 4) m.observe(still, now);
    last = run(m, { sampleMs: 4, deviceMs: 10, durationMs: 200, start: last + 1000 });
    const r = m.reading(last)!;
    expect(r.hz).toBeGreaterThan(95);
    expect(r.hz).toBeLessThan(105);
  });

  it('只看最近 3 秒，舊資料會被丟掉', () => {
    const m = new RateMeter();
    const last = run(m, { sampleMs: 4, deviceMs: 10, durationMs: 500 });
    expect(m.reading(last + RateMeter.WINDOW_MS + 1)).toBeNull();
  });

  it('reset 後重新量', () => {
    const m = new RateMeter();
    const last = run(m, { sampleMs: 4, deviceMs: 10, durationMs: 500 });
    m.reset();
    expect(m.reading(last)).toBeNull();
  });

  it('非有限值的輸入忽略', () => {
    const m = new RateMeter();
    m.observe(Number.NaN, 0);
    m.observe(1, Number.POSITIVE_INFINITY);
    expect(m.reading(0)).toBeNull();
  });

  it('長時間沒人讀也不會無限長大', () => {
    const m = new RateMeter();
    // 4ms 取樣 60 秒 = 15000 筆；陣列有上限，reading 仍正常
    const last = run(m, { sampleMs: 4, deviceMs: 10, durationMs: 60_000 });
    const r = m.reading(last)!;
    expect(r.verdict).toBe('ok');
  });
});
