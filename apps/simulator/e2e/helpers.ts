import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

/** 跳過 onboarding / 觸控提示，專注核心流程 */
export async function skipOnboarding(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('creafly_guide_done_v1', '1');
    sessionStorage.setItem('creafly_hint_shown', '1');
  });
}

/** 訪客快速進場（不測帳號雲端進度） */
export async function guestLogin(page: Page, name = '相容測試'): Promise<void> {
  await page.goto('/');
  await expect(page.locator('#login-modal')).toBeVisible();
  await page.fill('#login-name', name);
  await page.locator('.emoji-btn[data-emoji="🐯"]').click();
  const start = page.locator('#login-start');
  if (await start.isVisible()) {
    await start.click();
  } else {
    await start.tap();
  }
  await page.locator('#level-intro-start').click();
}

export async function dismissLevelIntroIfNeeded(page: Page): Promise<void> {
  const btn = page.locator('#level-intro-start');
  if (await btn.isVisible({ timeout: 2000 }).catch(() => false)) {
    await btn.click();
  }
}

/**
 * 等關卡開始的 3-2-1 倒數結束（倒數中手動操控是鎖住的）。
 * 倒數結束才開始計時，所以看 levelState.startTime。
 */
export async function waitForFlightReady(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(
          () => (window as unknown as { CREAFLY: { levelState: { startTime: number } } }).CREAFLY.levelState.startTime,
        ),
      { timeout: 10_000 },
    )
    .toBeGreaterThan(0);
}

/**
 * 頂列「設定」面板裡的開關（視角、物理、搖桿、背景、聲音……）。
 * 桌機與橫式：先打開設定面板；直式手機：設定在選單抽屜裡直接攤開。
 * 頂列上本來就看得到的按鈕（回家、暫停）直接回傳。
 */
export async function headerButton(page: Page, id: string) {
  const btn = page.locator(`#${id}`);
  await expect(btn).toBeAttached();
  if (await btn.isVisible()) return btn;
  const menu = page.locator('#portrait-menu-btn');
  if (await menu.isVisible()) {
    if (!(await page.locator('body').evaluate((b) => b.classList.contains('portrait-menu-open')))) await menu.click();
  } else {
    const inPanel = await btn.evaluate((el) => !!el.closest('#header-more-panel'));
    if (inPanel && !(await page.locator('#header-more').evaluate((el) => el.classList.contains('open')))) {
      await page.locator('#header-more-btn').click();
    }
  }
  await expect(btn).toBeVisible();
  return btn;
}

/** 右下活動選單裡的按鈕（足球對戰／足球練習／大亂鬥）：選單收著就先打開 */
export async function activityButton(page: Page, id: 'soccer-mp-btn' | 'soccer-btn' | 'arena-btn') {
  const btn = page.locator(`#${id}`);
  if (!(await btn.isVisible())) await page.locator('#entry-drawer-toggle').click();
  await expect(btn).toBeVisible();
  return btn;
}
