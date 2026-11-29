import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HudLayout } from './hudLayout';
import { PROGRAM_TABS_QUERY, ProgramLayout } from './programLayout';

const css = readFileSync(new URL('./style.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

describe('HudLayout 儀表讓位搖桿', () => {
  it('寬畫面：儀表夾在左右搖桿中間', () => {
    // 1280 寬：左桿 32..202、右桿 1078..1248，儀表 300 寬置中 490..790
    expect(HudLayout.dockFitsBetween(1280, 300, { left: 32, right: 202 }, { left: 1078, right: 1248 })).toBe(true);
  });

  it('橫式手機 844：右桿沒內縮時仍放得下', () => {
    expect(HudLayout.dockFitsBetween(844, 240, { left: 32, right: 202 }, { left: 642, right: 812 })).toBe(true);
  });

  it('太窄就抬到搖桿上方（回傳 false）', () => {
    expect(HudLayout.dockFitsBetween(600, 300, { left: 32, right: 202 }, { left: 398, right: 568 })).toBe(false);
  });

  it('右桿被活動鈕擠進來：儀表改放在兩桿空隙正中', () => {
    // 844：左桿 32..202、右桿 494..664 → 空隙 214..482，中心 348
    expect(HudLayout.dockCenter(844, 232, { left: 32, right: 202 }, { left: 494, right: 664 })).toBe(348);
    expect(HudLayout.dockCenter(1280, 300, { left: 32, right: 202 }, { left: 1078, right: 1248 })).toBe(640);
    expect(HudLayout.dockCenter(600, 300, { left: 32, right: 202 }, { left: 398, right: 568 })).toBeNull();
  });

  it('活動選單：上方放得下往上開，被抬到搖桿上方時改往左', () => {
    expect(HudLayout.entryOpenDir(844, 150, 56)).toBe('up');
    expect(HudLayout.entryOpenDir(120, 150, 56)).toBe('left');
  });
});

describe('ProgramLayout 積木區寬度', () => {
  it('不小於 300，也不把場景擠到 360 以下', () => {
    expect(ProgramLayout.clampWidth(100, 1280)).toBe(300);
    expect(ProgramLayout.clampWidth(500, 1280)).toBe(500);
    expect(ProgramLayout.clampWidth(1200, 1280)).toBe(920);
    expect(ProgramLayout.clampWidth(500, 600)).toBe(300);
  });
});

describe('版面分區與樣式一致', () => {
  it('頂列三區、設定面板四組都在', () => {
    for (const id of ['header-tools', 'level-current-name', 'header-more-panel', 'task-hud', 'status-hud', 'entry-drawer-toggle', 'program-tabs']) {
      expect(html).toContain(`id="${id}"`);
    }
    expect((html.match(/class="settings-group"/g) ?? []).length).toBe(4);
  });

  it('程式分頁的查詢與樣式一致', () => {
    expect(css).toContain('@media (orientation: portrait) and (max-width: 520px), (orientation: landscape) and (max-height: 520px)');
    expect(PROGRAM_TABS_QUERY).toBe('(orientation: portrait) and (max-width: 520px), (orientation: landscape) and (max-height: 520px)');
  });

  it('樣式寫了儀表位置變數、觸控時藏操作說明、導覽時藏關卡說明', () => {
    expect(css).toContain('var(--dock-bottom, var(--sp-4))');
    expect(css).toContain('body.touch-joysticks:not(.gamepad-connected):not(.ble-connected) #help-hud');
    expect(css).toContain('body.guide-active #level-intro.show');
  });
});
