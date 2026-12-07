import { describe, expect, it } from 'vitest';
import { PadDiagnostics, type PadReportInput } from './padDiagnostics';

const base: PadReportInput = {
  userAgent: 'TestUA/1.0',
  id: 'Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)',
  mapping: '',
  axes: 8,
  buttons: 24,
  rate: { meanIntervalMs: 4, hz: 250, atLeast: false, verdict: 'ok' },
  ble: null,
  at: '2026-12-07T00:00:00.000Z',
};

describe('PadDiagnostics.rateText', () => {
  it('還沒量到時請使用者轉動搖桿', () => {
    expect(PadDiagnostics.rateText(null)).toContain('持續轉動搖桿');
  });

  it('夠快時說足夠；量到取樣上限時說「至少」', () => {
    expect(PadDiagnostics.rateText({ meanIntervalMs: 4, hz: 250, atLeast: false, verdict: 'ok' })).toBe(
      '更新頻率約 250 Hz（每 4.0 ms 一筆）：足夠',
    );
    const capped = PadDiagnostics.rateText({ meanIntervalMs: 16, hz: 62.5, atLeast: true, verdict: 'ok' });
    expect(capped).toContain('至少約 63 Hz');
    expect(capped).toContain('足夠');
  });

  it('偏慢時說明原因與怎麼再確認', () => {
    const slow = PadDiagnostics.rateText({ meanIntervalMs: 40, hz: 25, atLeast: false, verdict: 'slow' });
    expect(slow).toContain('約 25 Hz');
    expect(slow).toContain('偏慢');
    expect(slow).toContain('大幅轉動');
  });

  it('電腦忙碌量不準時，不說偏慢', () => {
    const unknown = PadDiagnostics.rateText({ meanIntervalMs: 40, hz: 25, atLeast: true, verdict: 'unknown' });
    expect(unknown).toContain('量不準');
    expect(unknown).not.toContain('偏慢');
  });
});

describe('PadDiagnostics.hasNoAxes', () => {
  it('只在已連線且 0 軸時成立', () => {
    expect(PadDiagnostics.hasNoAxes(0, true)).toBe(true);
    expect(PadDiagnostics.hasNoAxes(0, false)).toBe(false);
    expect(PadDiagnostics.hasNoAxes(4, true)).toBe(false);
  });
});

describe('PadDiagnostics.report', () => {
  it('列出名稱、原始 id、型號、mapping、軸鍵數、頻率', () => {
    const text = PadDiagnostics.report(base);
    expect(text).toContain('搖桿名稱：Radiomaster Pocket Joystick');
    expect(text).toContain('原始 id：Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)');
    expect(text).toContain('USB 型號：1209:4f54');
    expect(text).toContain('mapping：（非標準）');
    expect(text).toContain('軸數：8　按鈕數：24');
    expect(text).toContain('更新頻率：約 250 Hz（平均每 4.0 ms）');
    expect(text).not.toContain('沒有回報任何軸');
  });

  it('頻率欄位分得出「至少」、偏慢、量不準', () => {
    const capped = PadDiagnostics.report({ ...base, rate: { meanIntervalMs: 20, hz: 50, atLeast: true, verdict: 'ok' } });
    expect(capped).toContain('更新頻率：至少約 50 Hz（受本頁取樣限制）');
    const slow = PadDiagnostics.report({ ...base, rate: { meanIntervalMs: 40, hz: 25, atLeast: false, verdict: 'slow' } });
    expect(slow).toContain('約 25 Hz（平均每 40.0 ms），偏慢');
    const unknown = PadDiagnostics.report({
      ...base,
      rate: { meanIntervalMs: 40, hz: 25, atLeast: true, verdict: 'unknown' },
    });
    expect(unknown).toContain('電腦忙碌量不準');
  });

  it('沒有搖桿時只說未偵測到', () => {
    const text = PadDiagnostics.report({ ...base, id: null });
    expect(text).toContain('USB／系統搖桿：未偵測到');
    expect(text).not.toContain('軸數');
    expect(text).not.toContain('藍牙');
  });

  it('藍牙搖桿連線時也寫進報告', () => {
    const text = PadDiagnostics.report({ ...base, id: null, ble: 'pyController' });
    expect(text).toContain('藍牙搖桿：已連線（pyController）');
    expect(text).toContain('USB／系統搖桿：未偵測到');
  });

  it('Safari 沒有型號、沒量到頻率、0 軸時都照實寫', () => {
    const text = PadDiagnostics.report({ ...base, id: 'Xbox Wireless Controller', mapping: 'standard', axes: 0, rate: null });
    expect(text).toContain('USB 型號：瀏覽器未提供');
    expect(text).toContain('mapping：standard');
    expect(text).toContain('更新頻率：未量到');
    expect(text).toContain('沒有回報任何軸');
  });
});
