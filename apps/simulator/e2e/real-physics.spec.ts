import { expect, test } from '@playwright/test';
import { guestLogin, headerButton, skipOnboarding, waitForFlightReady } from './helpers';

test.beforeEach(async ({ page }) => {
  await skipOnboarding(page);
  await page.addInitScript(() => localStorage.removeItem('creafly_flight_physics'));
});

test.describe('真實物理（剛體四軸）', () => {
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name === 'webkit-ipad', 'iPad 沒有實體鍵盤；物理本身由單元測試與 V8≡JSC 驗證');
  });

  test('手動：設定裡切真實物理，油門要自己推，儀表顯示推力與重量', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await guestLogin(page, '真實物理');
    await waitForFlightReady(page);
    const btn = await headerButton(page, 'physics-btn');
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(page.locator('body')).toHaveClass(/physics-real/);
    await expect(page.locator('#physics-live')).toBeVisible();
    await expect(page.locator('#phys-throttle-label')).toHaveText('油門');
    // 油門推過懸停才離地（約 1 秒），不像簡易物理一按就起飛
    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => window.CREAFLY.droneState.isGrounded)).toBe(true);
    await page.waitForTimeout(1400);
    await page.keyboard.up('ArrowUp');
    await expect.poll(() => page.evaluate(() => window.CREAFLY.droneState.position.y), { timeout: 5_000 }).toBeGreaterThan(1);
  });

  test('程式模式：積木下指令，飛控追著飛、等到位才下一步，最後真的降落', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await guestLogin(page, '程式真實');
    const btn = await headerButton(page, 'physics-btn');
    await btn.click();
    await page.keyboard.press('Escape');
    await page.locator('#mode-mp-toggle').click();
    await expect(page.locator('body')).toHaveClass(/mode-program/);
    await page.evaluate(() =>
      window.CREAFLY.runProgram('await CREAFLY.takeoff(2);\nawait CREAFLY.forward(2);\nawait CREAFLY.land();'),
    );
    await expect(page.locator('body')).toHaveClass(/program-running/);
    await expect(page.locator('#phys-throttle-label')).toHaveText('油門（飛控）');
    await expect(page.locator('body')).not.toHaveClass(/program-running/, { timeout: 30_000 });
    const s = await page.evaluate(() => ({
      grounded: window.CREAFLY.droneState.isGrounded,
      z: window.CREAFLY.droneState.position.z,
    }));
    expect(s.grounded).toBe(true);
    expect(s.z).toBeLessThan(-1.7);
    expect(s.z).toBeGreaterThan(-2.3);
  });
});

test.describe('真實物理細項與第 4 章', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.removeItem('creafly_real_opts'));
  });

  test('設定面板：開真實物理才出現細項，改了會記住；風切換會繞一圈', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await guestLogin(page, '細項');
    const physics = await headerButton(page, 'physics-btn');
    await expect(page.locator('#real-opt-altHold')).toBeHidden();
    await physics.click();
    const alt = page.locator('#real-opt-altHold');
    await expect(alt).toBeVisible();
    await expect(alt).toHaveAttribute('aria-pressed', 'false');
    await alt.click();
    await expect(alt).toHaveAttribute('aria-pressed', 'true');
    const wind = page.locator('#real-opt-wind');
    await expect(wind).toContainText('依關卡');
    await wind.click();
    await expect(wind).toContainText('關');
    await wind.click();
    await expect(wind).toContainText('微風');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('creafly_real_opts') ?? '{}'));
    expect(saved).toMatchObject({ altHold: true, wind: 'light' });
  });

  test('第 4 章：一進關就是真實物理，切換鈕與強制的細項鎖住；離開回到簡易', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?level=4-3');
    await expect(page.locator('#login-modal')).toBeVisible();
    await page.fill('#login-name', '第四章');
    await page.locator('.emoji-btn[data-emoji="🐯"]').click();
    await page.locator('#login-start').click();
    await expect(page.locator('#level-intro')).toBeVisible();
    await expect(page.locator('#level-intro .level-intro-title')).toContainText('4-3');
    await page.locator('#level-intro-start').click();
    await expect(page.locator('body')).toHaveClass(/physics-real/);
    const physics = await headerButton(page, 'physics-btn');
    await expect(physics).toBeDisabled();
    await expect(page.locator('#real-opt-altHold')).toBeDisabled();
    await expect(page.locator('#real-opt-altHold')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    // 換到第 1 章：回到自己的選擇（預設簡易）
    await page.locator('#level-menu-toggle').click();
    await page.locator('.level-btn[data-level="1-2"]').click();
    await expect(page.locator('body')).not.toHaveClass(/physics-real/);
  });

  test('撞太快會墜毀：畫面跳墜毀字卡，之後自動倒回', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await guestLogin(page, '墜毀');
    await waitForFlightReady(page);
    const physics = await headerButton(page, 'physics-btn');
    await physics.click();
    await page.keyboard.press('Escape');
    // 從 8 m 關掉馬達摔下來
    await page.evaluate(() => {
      const d = window.CREAFLY.droneState;
      d.position.y = 8;
      d.isGrounded = false;
      d.isFlying = true;
    });
    await expect(page.locator('#impact-pop')).toHaveClass(/tone-crash/, { timeout: 5_000 });
    await expect(page.locator('#impact-pop')).toContainText('墜毀');
    await expect(page.locator('#toast')).toContainText('倒回', { timeout: 5_000 });
  });
});
