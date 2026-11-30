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
