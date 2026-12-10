import { describe, expect, it } from 'vitest';
import { FLIGHT_MODES } from '../src/fc/level';
import { MODE_STARS, modeOption, stars } from '../src/ui/mode-difficulty';

describe('flight mode difficulty', () => {
  it('rates P easiest (1 star) up to 3D (5 stars), every step harder', () => {
    const order = ['dji-p', 'dji-s', 'dji-a', 'angle', 'horizon', 'acro', '3d'] as const;
    const n = order.map((m) => MODE_STARS[m]);
    expect(n[0]).toBe(1);
    expect(n[n.length - 1]).toBe(5);
    for (let i = 1; i < n.length; i++) expect(n[i]!).toBeGreaterThan(n[i - 1]!);
  });

  it('every mode in the menu shows its stars', () => {
    expect(stars(3.5)).toBe('★★★½');
    expect(modeOption('dji-p')).toBe('DJI P 定位 ★'); // CREAFLY：繁中名稱
    expect(modeOption('acro')).toBe('手動 ★★★★');
    for (const m of FLIGHT_MODES) expect(modeOption(m)).toMatch(/★/);
  });

  it('the menu (and the M key) goes from fewest to most stars', () => {
    const n = FLIGHT_MODES.map((m) => MODE_STARS[m]);
    for (let i = 1; i < n.length; i++) expect(n[i]!).toBeGreaterThan(n[i - 1]!);
  });
});
