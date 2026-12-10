import { expect, test } from '@playwright/test';
import { guestLogin, skipOnboarding } from './helpers';

// V2：FPV 動作教練（apps/fpv，移植自 AdisonStudio/fpv-trainer，畫面改寫成 Babylon.js）。
// 選關選單的第二個分頁列出 V2 所有招式，點了在同一頁全螢幕打開（同網域 iframe），不開新分頁；
// 現有關卡、進度、授權標記都不受影響，關掉 V2 就回到原本的關卡。

test.beforeEach(async ({ page }) => {
  await skipOnboarding(page);
});

test('選關選單的 V2 分頁列出招式，在同一頁打開、關掉回原關卡；原本的關卡不變', async ({ page, context }) => {
  // 預先放一筆 V2 進度：懸停已通過（V2 存在同網域 localStorage）
  await page.addInitScript(() => {
    localStorage.setItem('fpv-trainer.progress', JSON.stringify({ 'hover//angle': { recent: [true, true, true], passed: true } }));
  });
  await guestLogin(page);
  await page.click('#level-menu-toggle');
  const holder = page.locator('#level-selector-btns');
  await expect(holder.locator('[data-level]').first()).toBeVisible();
  const levelCount = await holder.locator('[data-level]').count();
  await expect(page.locator('#level-v2-btns')).toBeHidden();

  // 切到 V2 分頁：課程關卡藏起來，V2 的 63 招＋自由飛行出現
  await page.click('#level-tab-v2');
  await expect(holder).toBeHidden();
  const list = page.locator('#level-v2-btns');
  await expect(list.locator('[data-v2-skill]')).toHaveCount(63);
  await expect(list.locator('#level-v2-open')).toContainText('自由飛行');
  await expect(list.locator('.level-v2-title').first()).toHaveText('Lv1 · 基本功（1/9）');
  const hover = list.locator('[data-v2-skill="hover"]');
  await expect(hover).toContainText('懸停定點');
  await expect(hover).toHaveClass(/completed/);
  await expect(list.locator('[data-v2-skill="line"]')).not.toHaveClass(/completed/);
  // V2 的按鈕不是關卡：不會被模擬器的進度勾勾或授權鎖標到
  await expect(list.locator('[data-level]')).toHaveCount(0);
  expect(await holder.locator('[data-level]').count()).toBe(levelCount);

  // 點招式：不開新分頁，同一頁蓋上全螢幕的 V2
  let popups = 0;
  context.on('page', () => popups++);
  await list.locator('[data-v2-skill="backflip"]').click();
  await expect(page.locator('#level-selector')).not.toHaveClass(/open/);
  const overlay = page.locator('#v2-overlay');
  await expect(overlay).toBeVisible();
  await expect(page.locator('#v2-frame')).toHaveAttribute('src', '/v2/?embed=1&lang=zh-TW&skill=backflip&start=1');
  const v2 = page.frameLocator('#v2-frame');
  await expect(v2.locator('.topbar strong')).toHaveText('FPV 動作教練');
  await expect(v2.locator('#ext-canvas')).toBeVisible();
  await expect(v2.locator('#scene-gl')).toBeAttached(); // Babylon.js 的全視窗畫布
  const help = v2.locator('dialog#about');
  if (await help.evaluate((d) => (d as HTMLDialogElement).open).catch(() => false)) await help.locator('.actions button').click();
  expect(popups).toBe(0);
  // 模擬器本身還在（房間、關卡不中斷）
  await expect(page.locator('#scene-canvas')).toBeAttached();

  // 左上「← CREAFLY」關掉 V2，回到原本這一頁
  await v2.locator('#creafly-back').click();
  await expect(overlay).toHaveCount(0);
  await expect(page.locator('#scene-canvas')).toBeVisible();
  expect(popups).toBe(0);
});

test('V2 本身：繁中介面、回 CREAFLY 連結、沒有第三方統計與作者的回報表單', async ({ page }) => {
  const external: string[] = [];
  const errors: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.protocol === 'blob:' || u.protocol === 'data:') return; // Babylon.js 在本機產生的資料（材質、HDR 解碼），不是對外連線
    if (u.hostname !== 'localhost') external.push(r.url());
  });
  page.on('pageerror', (e) => errors.push(e.message));

  // 經由模擬器的網址打開（和正式站一樣是 /v2/）
  await page.goto('/v2/');
  await expect(page).toHaveTitle('FPV 動作教練');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-TW');
  await expect(page.locator('.topbar strong')).toHaveText('FPV 動作教練');
  const back = page.locator('#creafly-back');
  await expect(back).toBeVisible();
  await expect(back).toHaveAttribute('href', '../'); // 回上一層就是模擬器
  // 3D 畫面有起來
  await expect(page.locator('#ext-canvas')).toBeVisible();
  await expect(page.locator('#goggle-canvas')).toBeVisible();
  await expect(page.locator('#scene-gl')).toBeAttached();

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
