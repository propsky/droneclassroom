import { expect, test } from '@playwright/test';
import { guestLogin, skipOnboarding } from './helpers';

// V2：FPV 動作教練（apps/fpv，移植自 AdisonStudio/fpv-trainer）。
// 選關選單最下面多一段 V2，開新分頁；現有關卡、進度、授權標記都不受影響。

test.beforeEach(async ({ page }) => {
  await skipOnboarding(page);
});

test('選關選單最下面有 V2，開新分頁到 FPV 動作教練，原本的關卡不變', async ({ page, context }) => {
  await guestLogin(page);
  await page.click('#level-menu-toggle');
  const holder = page.locator('#level-selector-btns');
  await expect(holder.locator('[data-level]').first()).toBeVisible();
  const levelCount = await holder.locator('[data-level]').count();

  const v2 = page.locator('#level-v2-open');
  await expect(v2).toBeVisible();
  await expect(v2).toContainText('FPV 動作教練');
  await expect(page.locator('.level-v2-title')).toHaveText('V2 · FPV 動作教練（試行）');
  // 排在所有關卡之後、本身不是關卡（不會被進度勾勾或授權鎖標到）
  await expect(holder.locator('> *').last()).toHaveId('level-v2-open');
  await expect(v2).not.toHaveAttribute('data-level');
  await expect(v2).not.toHaveClass(/completed|entitlement-locked|active/);
  expect(await holder.locator('[data-level]').count()).toBe(levelCount);

  const [popup] = await Promise.all([context.waitForEvent('page'), v2.click()]);
  // 選單關掉、原本這頁留著（房間、關卡不中斷）
  await expect(page.locator('#level-selector')).not.toHaveClass(/open/);
  await expect(page.locator('#scene-canvas')).toBeAttached();

  await popup.waitForLoadState('domcontentloaded');
  // V2 會把語言寫進網址（?lang=zh-TW）
  expect(popup.url()).toMatch(/^http:\/\/localhost:5176\/(\?|$)/);
  await expect(popup).toHaveTitle('FPV 動作教練');
});

test('V2 本身：繁中介面、回 CREAFLY 連結、沒有第三方統計與作者的回報表單', async ({ page }) => {
  const external: string[] = [];
  const errors: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.hostname !== 'localhost') external.push(r.url());
  });
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('http://localhost:5176/');
  await expect(page).toHaveTitle('FPV 動作教練');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-TW');
  await expect(page.locator('.topbar strong')).toHaveText('FPV 動作教練');
  const back = page.locator('#creafly-back');
  await expect(back).toBeVisible();
  await expect(back).toHaveAttribute('href', 'http://localhost:5173/');
  // 3D 畫面有起來
  await expect(page.locator('#ext-canvas')).toBeVisible();
  await expect(page.locator('#goggle-canvas')).toBeVisible();

  // 第一次開啟會跳出「快速上手」（原專案行為），關掉後才操作
  const help = page.locator('dialog#about');
  await expect(help).toHaveAttribute('open', '');
  await help.locator('.actions button').click();
  await expect(help).not.toHaveAttribute('open', '');

  // 右下「!」只剩說明，沒有回報表單、沒有贊助區
  await page.locator('.sponsor-btn').click();
  const card = page.locator('.sponsor-card');
  await expect(card).toBeVisible();
  await expect(card.locator('li').first()).toBeVisible();
  await expect(card).not.toContainText('反饋');
  await expect(card).not.toContainText('贊助');
  // 沒有詢問統計的橫幅
  await expect(page.locator('.consent-bar')).toHaveCount(0);

  await page.waitForTimeout(1000);
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});
