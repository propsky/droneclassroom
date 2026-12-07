import { expect, test, type Page } from '@playwright/test';
import { guestLogin, headerButton, skipOnboarding } from './helpers';

// 搖桿連線診斷：裝置名稱 / USB 型號、更新頻率、沒有軸的警告、連不上的檢查清單、壞掉的校正存檔備份。
// 用假的 navigator.getGamepads 模擬一支 EdgeTX 遙控器，時間戳每 periodMs 換一次（= 裝置的更新頻率）。

const RC_ID = 'Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)';

async function fakeRadio(page: Page, opts: { axes: number; periodMs: number }): Promise<void> {
  await page.addInitScript(
    ({ id, axes, periodMs }) => {
      const buttons = Array.from({ length: 24 }, () => ({ pressed: false, touched: false, value: 0 }));
      const pad = () => ({
        id,
        index: 0,
        connected: true,
        mapping: '',
        timestamp: Math.floor(performance.now() / periodMs) * periodMs,
        axes: new Array<number>(axes).fill(0),
        buttons,
      });
      Object.defineProperty(Navigator.prototype, 'getGamepads', {
        configurable: true,
        value: () => [pad(), null, null, null],
      });
    },
    { id: RC_ID, ...opts },
  );
}

async function openPadSettings(page: Page): Promise<void> {
  const btn = await headerButton(page, 'calib-fab');
  await btn.click();
  await expect(page.locator('#pad-settings-overlay')).toHaveClass(/show/);
}

test.beforeEach(async ({ page }) => {
  await skipOnboarding(page);
});

test.describe('搖桿連線診斷', () => {
  test('遙控器顯示乾淨名稱與 USB 型號，100Hz 裝置不會被判成偏慢', async ({ page }) => {
    await fakeRadio(page, { axes: 8, periodMs: 10 });
    await guestLogin(page);
    await openPadSettings(page);

    const status = page.locator('#pad-settings-status');
    await expect(status).toContainText('已連線：Radiomaster Pocket Joystick');
    await expect(status).not.toContainText('Vendor');
    await expect(status).toContainText('USB 1209:4f54');
    await expect(page.locator('#pad-settings-noaxes')).toBeHidden();

    // 頁面在畫 3D 時取樣計時器會被拖慢（headless 約 20ms 一次），量到的可能只是取樣上限。
    // 要保證的是：快的裝置絕不判成偏慢；量得到時數字接近 100Hz，量不到時說「至少」或「量不準」。
    const rate = page.locator('#pad-settings-rate');
    await expect(rate).toBeVisible();
    await expect(rate).toContainText(/足夠|量不準/, { timeout: 5000 });
    const text = (await rate.textContent()) ?? '';
    expect(text).not.toContain('偏慢');
    await expect(rate).not.toHaveClass(/slow/);
    if (!/至少|量不準/.test(text)) {
      const hz = Number(/約 (\d+) Hz/.exec(text)?.[1]);
      expect(hz).toBeGreaterThan(70);
      expect(hz).toBeLessThan(130);
    }

    // 複製診斷資訊：剪貼簿可能被拒，但文字框一定要出現完整內容
    await page.locator('#pad-settings-help summary').click();
    await page.locator('#pad-copy-diag').click();
    const diag = page.locator('#pad-diag-text');
    await expect(diag).toBeVisible();
    await expect(diag).toHaveValue(/USB 型號：1209:4f54/);
    await expect(diag).toHaveValue(/軸數：8　按鈕數：24/);
    await expect(diag).toHaveValue(/更新頻率：(至少)?約 \d+ Hz/);

    // 關掉面板後停止量測（不留 4ms 計時器）
    await page.locator('#pad-settings-close').click();
    await expect(page.locator('#pad-settings-overlay')).not.toHaveClass(/show/);
  });

  test('12.5Hz 的裝置標成偏慢', async ({ page }) => {
    // 80ms 一筆：即使取樣被拖到 20～50ms 一次，仍分得出是裝置慢
    await fakeRadio(page, { axes: 8, periodMs: 80 });
    await guestLogin(page);
    await openPadSettings(page);
    const rate = page.locator('#pad-settings-rate');
    await expect(rate).toContainText('偏慢', { timeout: 5000 });
    await expect(rate).toHaveClass(/slow/);
  });

  test('只有按鈕沒有軸時提醒改 USB Joystick 設定', async ({ page }) => {
    await fakeRadio(page, { axes: 0, periodMs: 10 });
    await guestLogin(page);
    await openPadSettings(page);
    const warn = page.locator('#pad-settings-noaxes');
    await expect(warn).toBeVisible();
    await expect(warn).toContainText('Classic');
  });

  test('沒連線時從操控提示打開檢查清單', async ({ page }) => {
    await guestLogin(page);
    // 「搖桿設定」鈕要連線後才出現；連線提示在同一組（操控）裡。
    // 用觸控搖桿鈕打開那一組：藍牙鈕在 Safari 會隱藏（不支援 Web Bluetooth）
    await headerButton(page, 'touch-joystick-btn');
    const help = page.locator('#pad-hint-help');
    await expect(help).toBeVisible({ timeout: 5000 });
    await help.click();
    await expect(page.locator('#pad-settings-overlay')).toHaveClass(/show/);
    await expect(page.locator('#pad-settings-status')).toContainText('尚未連線搖桿');
    await expect(page.locator('#pad-settings-help')).toHaveAttribute('open', '');
    await expect(page.locator('#pad-settings-help')).toContainText('USB Joystick (HID)');
    await expect(page.locator('#pad-settings-rate')).toBeHidden();
    await expect(page.locator('#pad-settings-noaxes')).toBeHidden();
  });

  test('讀不懂的校正存檔先備份原文，再換成預設值', async ({ page }) => {
    await page.addInitScript(() => {
      // 只在第一次載入放壞資料，之後的載入看程式有沒有修好
      if (sessionStorage.getItem('e2e_seeded')) return;
      sessionStorage.setItem('e2e_seeded', '1');
      localStorage.setItem('creafly_gamepad_calib', '{not json');
    });
    await page.goto('/');
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('creafly_gamepad_calib.invalid')))
      .toBe('{not json');
    const fixed = await page.evaluate(() => localStorage.getItem('creafly_gamepad_calib'));
    expect(() => JSON.parse(fixed ?? '')).not.toThrow();
    expect(JSON.parse(fixed ?? '{}').axes).toEqual({ throttle: 1, pitch: 3, yaw: 0, roll: 2 });

    // 重新載入：存檔已正常，不再覆寫備份
    await page.evaluate(() => localStorage.setItem('creafly_gamepad_calib.invalid', 'kept'));
    await page.reload();
    await page.waitForLoadState('domcontentloaded');
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('creafly_gamepad_calib.invalid')))
      .toBe('kept');
  });
});
