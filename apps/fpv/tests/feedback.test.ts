import { describe, expect, it } from 'vitest';
import { diagnosticsText, prefillUrl } from '../src/feedback/report';
import { RecentErrors } from '../src/feedback/recent-errors';

const D = { url: 'https://x/?skill=hover&mode=demo', version: 'abc1234', lang: 'zh-TW', stickMode: '2', userAgent: 'UA', viewport: '1488×900', errors: ['TypeError: boom'] };
const FORM = 'https://docs.google.com/forms/d/e/X/viewform';

describe('problem report', () => {
  it('leaves room for the steps, then what helps reproduce it', () => {
    const text = diagnosticsText('自動附上：', D);
    expect(text.startsWith('\n\n')).toBe(true);
    for (const part of ['自動附上：', 'URL: https://x/?skill=hover&mode=demo', 'Version: abc1234', 'Mode 2', '- TypeError: boom']) expect(text).toContain(part);
  });

  it('a pre-filled form link, shortened when too long', () => {
    expect(prefillUrl(FORM, 'entry.1', 'a & b')).toBe(`${FORM}?usp=pp_url&entry.1=${encodeURIComponent('a & b')}`);
    const long = prefillUrl(FORM, 'entry.1', 'x'.repeat(5000));
    expect(long.length).toBeLessThanOrEqual(1900);
    expect(decodeURIComponent(long.split('entry.1=')[1]!).endsWith('…')).toBe(true);
  });

  it('keeps the last five errors, messages only', () => {
    const r = new RecentErrors();
    for (let i = 0; i < 7; i++) r.add(new Error(`e${i}`));
    r.add('plain');
    expect(r.all).toEqual(['Error: e3', 'Error: e4', 'Error: e5', 'Error: e6', 'plain']);
  });
});
