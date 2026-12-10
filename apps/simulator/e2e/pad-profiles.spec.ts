import { expect, test, type Page } from '@playwright/test';
import { guestLogin, headerButton, skipOnboarding, waitForFlightReady } from './helpers';

// 遙控器設定（不需實體硬體，用假的 navigator.getGamepads）：
// - 量行程：不回中的油門停在最低時按「量行程」→ 中心改用中間（B2），兩側行程分開存（B1）
// - 每支搖桿各存一份設定，換回來時套用它自己的（B3）
// - 單人手動關卡中搖桿斷線 → 自動暫停；程式模式不暫停（B5）

const RC = 'Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)';
const XBOX = 'Xbox 360 Controller (XInput STANDARD GAMEPAD)';

interface FakePad {
  id: string;
  axes: number[];
}

/** window.__pads 決定 getGamepads 回傳哪些搖桿；測試中改它就等於插拔、推桿 */
async function fakePads(page: Page, initial: FakePad[]): Promise<void> {
  await page.addInitScript((pads) => {
    const w = window as unknown as { __pads: FakePad[] };
    w.__pads = pads;
    const buttons = Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 }));
    Object.defineProperty(Navigator.prototype, 'getGamepads', {
      configurable: true,
      value: () => {
        const list: (object | null)[] = w.__pads.map((p, index) => ({
          id: p.id,
          index,
          connected: true,
          mapping: '',
          timestamp: performance.now(),
          axes: p.axes.slice(),
          buttons,
        }));
        while (list.length < 4) list.push(null);
        return list;
      },
    });
  }, initial);
}

async function setPads(page: Page, pads: FakePad[]): Promise<void> {
  await page.evaluate((p) => {
    (window as unknown as { __pads: FakePad[] }).__pads = p;
  }, pads);
}

/** 拔掉再插上另一支：中間要空一段，主迴圈才看得到斷線 */
async function swapPad(page: Page, next: FakePad): Promise<void> {
  await setPads(page, []);
  await expect(page.locator('body')).not.toHaveClass(/gamepad-connected/);
  await setPads(page, [next]);
  await expect(page.locator('body')).toHaveClass(/gamepad-connected/);
}

const config = (page: Page) =>
  page.evaluate(() => {
    const c = (window as unknown as { CREAFLY: { gamepadConfig: Record<string, unknown> } }).CREAFLY.gamepadConfig;
    return JSON.parse(JSON.stringify(c)) as {
      deadzone: number;
      center: number[];
      range: number[];
      spanBelow?: number[];
      spanAbove?: number[];
    };
  });

const stored = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);

async function setDeadzone(page: Page, value: number): Promise<void> {
  await page.locator('#pad-dz').evaluate((el, v) => {
    const input = el as HTMLInputElement;
    input.value = String(v);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

async function openPadSettings(page: Page): Promise<void> {
  await (await headerButton(page, 'calib-fab')).click();
  await expect(page.locator('#pad-settings-overlay')).toHaveClass(/show/);
}

test.beforeEach(async ({ page }) => {
  await skipOnboarding(page);
});

test.describe('遙控器設定（無硬體）', () => {
  test('不回中的油門停在最低時量行程：中心改用中間、兩側行程分開存', async ({ page }) => {
    // 油門在裝置軸 1（預設對應），最低 = +1
    await fakePads(page, [{ id: RC, axes: [0, 1, 0, 0] }]);
    await guestLogin(page);
    await openPadSettings(page);
    await page.locator('#pad-start-calib').click();
    await expect(page.locator('#calib-overlay')).toBeVisible();
    await page.locator('#map-pro').click();

    const row = page.locator('#map-table [data-row="throttle"]');
    await row.locator('.map-ends').click();
    await expect(row.locator('.map-ends')).toHaveText('完成');
    // 從最低推到最高再拉回最低（校正每 100ms 取樣一次）
    for (const v of [1, 0.3, -0.4, -1, -0.2, 0.6, 1]) {
      await setPads(page, [{ id: RC, axes: [0, v, 0, 0] }]);
      await page.waitForTimeout(150);
    }
    await row.locator('.map-ends').click();
    await expect(page.locator('#map-status')).toContainText('中心改用兩端中間');
    await expect(row.locator('.map-ends-text')).toContainText('中心 0.00');
    await expect(row.locator('.map-ends-text')).toContainText('行程 1.00/1.00');
    await page.locator('#calib-save').click();

    const c = await config(page);
    expect(c.center[1]).toBeCloseTo(0);
    expect(c.spanBelow?.[1]).toBeCloseTo(1);
    expect(c.spanAbove?.[1]).toBeCloseTo(1);
    // 共用存檔和這支搖桿自己的設定都有寫
    expect(JSON.parse((await stored(page, 'creafly_gamepad_calib')) ?? '{}').spanAbove?.[1]).toBeCloseTo(1);
    expect(JSON.parse((await stored(page, `creafly_gamepad_calib:${RC}`)) ?? '{}').center?.[1]).toBeCloseTo(0);
  });

  test('每支搖桿各存一份：換回來時套用它自己的設定；重置會全部清掉', async ({ page }) => {
    await fakePads(page, [{ id: RC, axes: [0, 0, 0, 0] }]);
    await guestLogin(page);
    // 這裡要反覆拔插：在手動關卡倒數結束後拔掉會自動暫停（另一個測試驗）。
    // 改到程式模式，結果才不受倒數跑到哪裡影響。
    await page.locator('#mode-mp-toggle').click();
    await expect(page.locator('body')).toHaveClass(/mode-program/);
    await openPadSettings(page);
    await setDeadzone(page, 0.25);
    await page.locator('#pad-settings-close').click();
    expect((await config(page)).deadzone).toBeCloseTo(0.25);
    expect(JSON.parse((await stored(page, `creafly_gamepad_calib:${RC}`)) ?? '{}').deadzone).toBeCloseTo(0.25);

    // 換一支沒有自己設定的：沿用共用存檔（= 以前的行為）
    await swapPad(page, { id: XBOX, axes: [0, 0, 0, 0] });
    expect((await config(page)).deadzone).toBeCloseTo(0.25);
    await openPadSettings(page);
    await expect(page.locator('#pad-settings-status')).toContainText('Xbox 360 Controller');
    await setDeadzone(page, 0.05);
    await page.locator('#pad-settings-close').click();
    expect(JSON.parse((await stored(page, `creafly_gamepad_calib:${XBOX}`)) ?? '{}').deadzone).toBeCloseTo(0.05);
    // 遙控器自己那份沒被蓋掉
    expect(JSON.parse((await stored(page, `creafly_gamepad_calib:${RC}`)) ?? '{}').deadzone).toBeCloseTo(0.25);

    // 換回遙控器：套用它自己的 0.25，不是最後存的 0.05
    await swapPad(page, { id: RC, axes: [0, 0, 0, 0] });
    expect((await config(page)).deadzone).toBeCloseTo(0.25);
    await expect(page.locator('#toast')).toContainText('已套用這支搖桿上次的設定');

    // 斷線時設定不變
    await setPads(page, []);
    await expect(page.locator('body')).not.toHaveClass(/gamepad-connected/);
    expect((await config(page)).deadzone).toBeCloseTo(0.25);

    // 重置：各搖桿的設定都刪掉
    await setPads(page, [{ id: RC, axes: [0, 0, 0, 0] }]);
    await expect(page.locator('body')).toHaveClass(/gamepad-connected/);
    await openPadSettings(page);
    await page.locator('#pad-reset-all').click();
    expect(await stored(page, `creafly_gamepad_calib:${XBOX}`)).toBeNull();
    expect((await config(page)).deadzone).toBeCloseTo(0.1);
    expect(JSON.parse((await stored(page, `creafly_gamepad_calib:${RC}`)) ?? '{}').deadzone).toBeCloseTo(0.1);
  });

  test('重新整理後，接上的搖桿仍套用它自己的設定', async ({ page }) => {
    await fakePads(page, [{ id: RC, axes: [0, 0, 0, 0] }]);
    await guestLogin(page);
    await page.evaluate(
      ([rc, xbox]) => {
        const fresh = {
          deadzone: 0.1,
          invertThrottle: false,
          invertPitch: false,
          axes: { throttle: 1, pitch: 3, yaw: 0, roll: 2 },
          buttonMap: { takeoff: 0, land: 1, reset: 2 },
          center: [0, 0, 0, 0],
          range: [1, 1, 1, 1],
        };
        localStorage.setItem('creafly_gamepad_calib', JSON.stringify({ ...fresh, deadzone: 0.05 }));
        localStorage.setItem(`creafly_gamepad_calib:${rc}`, JSON.stringify({ ...fresh, deadzone: 0.22 }));
        localStorage.setItem(`creafly_gamepad_calib:${xbox}`, '{broken');
      },
      [RC, XBOX],
    );
    await page.reload();
    await expect(page.locator('body')).toHaveClass(/gamepad-connected/);
    await expect.poll(async () => (await config(page)).deadzone).toBeCloseTo(0.22);

    // 讀不懂的那份：改用共用存檔，原文另存，提示學生重做（不被「偵測到搖桿」蓋掉）
    await swapPad(page, { id: XBOX, axes: [0, 0, 0, 0] });
    expect((await config(page)).deadzone).toBeCloseTo(0.05);
    expect(await stored(page, `creafly_gamepad_calib:${XBOX}.invalid`)).toBe('{broken');
    await expect(page.locator('#toast')).toContainText('這支搖桿上次的設定讀不到');
    // 前一支（和這支都是非標準）晚 2.5 秒的「非標準搖桿」提示不能蓋掉它
    await page.waitForTimeout(3000);
    await expect(page.locator('#toast')).not.toContainText('非標準搖桿');
  });

  test('手動關卡飛行中搖桿斷線 → 自動暫停；程式模式不暫停', async ({ page }) => {
    await fakePads(page, [{ id: RC, axes: [0, 0, 0, 0] }]);
    await guestLogin(page);
    await waitForFlightReady(page);
    await expect(page.locator('body')).toHaveClass(/gamepad-connected/);
    await setPads(page, []);
    await expect(page.locator('#pause-overlay')).toHaveClass(/show/);
    await expect(page.locator('#toast')).toContainText('搖桿斷線，已自動暫停');

    // 接回不會自動繼續
    await setPads(page, [{ id: RC, axes: [0, 0, 0, 0] }]);
    await expect(page.locator('body')).toHaveClass(/gamepad-connected/);
    await expect(page.locator('#pause-overlay')).toHaveClass(/show/);
    await page.locator('#pause-resume').click();
    await expect(page.locator('#pause-overlay')).not.toHaveClass(/show/);

    // 程式模式：飛行不靠搖桿，斷線不暫停
    await page.locator('#mode-mp-toggle').click();
    await expect(page.locator('body')).toHaveClass(/mode-program/);
    await setPads(page, []);
    await expect(page.locator('body')).not.toHaveClass(/gamepad-connected/);
    await page.waitForTimeout(300);
    await expect(page.locator('#pause-overlay')).not.toHaveClass(/show/);
  });
});
