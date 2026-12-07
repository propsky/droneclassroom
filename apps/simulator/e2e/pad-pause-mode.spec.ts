import { expect, test, type Page } from '@playwright/test';
import { guestLogin, headerButton, skipOnboarding, waitForFlightReady } from './helpers';

// 遙控器設定第三批（不需實體硬體，用假的 navigator.getGamepads）：
// - B4：通道對應表指定暫停開關／按鈕，飛行中撥開關暫停、撥回繼續
// - B6：握法（Mode 1/2/3）改提示、套用手把預設、操作說明卡跟著換

const RC = 'Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)';
const XBOX = 'Xbox 360 Controller (XInput STANDARD GAMEPAD)';

interface FakePad {
  id: string;
  axes: number[];
  buttons?: number[];
}

/** window.__pads 決定 getGamepads 回傳哪些搖桿；buttons 列出按著的按鈕編號 */
async function fakePads(page: Page, initial: FakePad[]): Promise<void> {
  await page.addInitScript((pads) => {
    const w = window as unknown as { __pads: FakePad[] };
    w.__pads = pads;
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
          buttons: Array.from({ length: 16 }, (_, i) => {
            const on = (p.buttons ?? []).includes(i);
            return { pressed: on, touched: on, value: on ? 1 : 0 };
          }),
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

/** 遙控器：0–3 搖桿置中，4–7 開關都在上段（-1） */
const radio = (patch: Record<number, number> = {}, buttons: number[] = []): FakePad => {
  const axes = [0, 0, 0, 0, -1, -1, -1, -1];
  for (const [i, v] of Object.entries(patch)) axes[Number(i)] = v;
  return { id: RC, axes, buttons };
};

const config = (page: Page) =>
  page.evaluate(() => {
    const c = (window as unknown as { CREAFLY: { gamepadConfig: Record<string, unknown> } }).CREAFLY.gamepadConfig;
    return JSON.parse(JSON.stringify(c)) as {
      axes: Record<string, number>;
      buttonMap: Record<string, number>;
      pause?: unknown;
    };
  });

/** pauseGame 會記下 pausedAt、繼續時歸零 */
const paused = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { CREAFLY: { levelState: { pausedAt: number } } }).CREAFLY.levelState.pausedAt !== 0,
  );

async function openChannelMap(page: Page): Promise<void> {
  await (await headerButton(page, 'calib-fab')).click();
  await expect(page.locator('#pad-settings-overlay')).toHaveClass(/show/);
  await page.locator('#pad-start-calib').click();
  await expect(page.locator('#calib-overlay')).toBeVisible();
}

async function saveAndClose(page: Page): Promise<void> {
  await page.locator('#calib-save').click();
  await expect(page.locator('#calib-overlay')).not.toBeVisible();
  const settings = page.locator('#pad-settings-overlay');
  if (await settings.evaluate((el) => el.classList.contains('show'))) await page.locator('#pad-settings-close').click();
  await expect(settings).not.toHaveClass(/show/);
}

test.beforeEach(async ({ page }) => {
  await skipOnboarding(page);
});

test.describe('暫停開關（無硬體）', () => {
  test('通道對應表指定開關 → 飛行中撥過去暫停、撥回來繼續', async ({ page }) => {
    await fakePads(page, [radio()]);
    await guestLogin(page);
    await openChannelMap(page);

    const row = page.locator('#map-table [data-row="pause"]');
    await expect(row).toBeVisible();
    await expect(row.locator('.map-hint')).toHaveText('選用');
    await row.locator('.map-assign').click();
    await expect(page.locator('#map-status')).toContainText('正在指定暫停');
    // 推搖桿不算
    await setPads(page, [radio({ 1: -0.9 })]);
    await expect(page.locator('#map-status')).toContainText('是油門');
    await setPads(page, [radio({ 5: 1 })]);
    await expect(page.locator('#map-status')).toContainText('暫停已指定為裝置軸 6（CH6）');
    await expect(row.locator('.map-device')).toHaveText('裝置軸 6');
    await setPads(page, [radio()]);
    await saveAndClose(page);
    expect((await config(page)).pause).toEqual({ kind: 'axis', index: 5, at: 0, above: true });

    await waitForFlightReady(page);
    expect(await paused(page)).toBe(false);
    await setPads(page, [radio({ 5: 1 })]);
    await expect(page.locator('#pause-overlay')).toHaveClass(/show/);
    await setPads(page, [radio()]);
    await expect(page.locator('#pause-overlay')).not.toHaveClass(/show/);

    // 開關停在暫停那邊時按畫面「繼續」：不會馬上又被暫停
    await setPads(page, [radio({ 5: 1 })]);
    await expect(page.locator('#pause-overlay')).toHaveClass(/show/);
    await page.locator('#pause-resume').click();
    await expect(page.locator('#pause-overlay')).not.toHaveClass(/show/);
    await page.waitForTimeout(300);
    expect(await paused(page)).toBe(false);
    // 撥回來（本來就沒暫停）什麼都不做；再撥過去才暫停
    await setPads(page, [radio()]);
    await page.waitForTimeout(200);
    expect(await paused(page)).toBe(false);
    await setPads(page, [radio({ 5: 1 })]);
    await expect(page.locator('#pause-overlay')).toHaveClass(/show/);
  });

  test('按鈕綁暫停：按一下暫停、再按一下繼續；起飛鍵不能拿來當暫停', async ({ page }) => {
    await fakePads(page, [radio()]);
    await guestLogin(page);
    await openChannelMap(page);
    const row = page.locator('#map-table [data-row="pause"]');
    await row.locator('.map-assign').click();
    await setPads(page, [radio({}, [0])]);
    await expect(page.locator('#map-status')).toContainText('按鈕 0 已經是起飛');
    await setPads(page, [radio()]);
    await setPads(page, [radio({}, [6])]);
    await expect(page.locator('#map-status')).toContainText('暫停已指定為按鈕 6');
    await expect(row.locator('.map-rev')).toBeHidden();
    await setPads(page, [radio()]);
    await saveAndClose(page);

    await waitForFlightReady(page);
    await setPads(page, [radio({}, [6])]);
    await expect(page.locator('#pause-overlay')).toHaveClass(/show/);
    await setPads(page, [radio()]);
    await page.waitForTimeout(200);
    await expect(page.locator('#pause-overlay')).toHaveClass(/show/);
    await setPads(page, [radio({}, [6])]);
    await expect(page.locator('#pause-overlay')).not.toHaveClass(/show/);
  });

  test('倒數中撥開關不暫停；重新整理後設定還在、接上時開關在暫停那邊也不會一進來就暫停', async ({ page }) => {
    await fakePads(page, [radio()]);
    await guestLogin(page);
    await page.evaluate(() => {
      const stored = {
        deadzone: 0.1,
        invertThrottle: false,
        invertPitch: false,
        axes: { throttle: 1, pitch: 3, yaw: 0, roll: 2 },
        buttonMap: { takeoff: 0, land: 1, reset: 2 },
        center: [0, 0, 0, 0],
        range: [1, 1, 1, 1],
        pause: { kind: 'axis', index: 5, at: 0, above: true },
      };
      localStorage.setItem('creafly_gamepad_calib', JSON.stringify(stored));
    });
    await setPads(page, [radio({ 5: 1 })]);
    await page.reload();
    // 關卡說明在 iPad 上比較晚出現：等它出來再按開始
    await page.locator('#level-intro-start').click();
    await expect(page.locator('body')).toHaveClass(/gamepad-connected/);
    expect((await config(page)).pause).toEqual({ kind: 'axis', index: 5, at: 0, above: true });
    // 3-2-1 倒數中撥回再撥過去：不暫停（core/pause.isPausable）
    const startTime = () =>
      page.evaluate(() => (window as unknown as { CREAFLY: { levelState: { startTime: number } } }).CREAFLY.levelState.startTime);
    expect(await startTime()).toBe(0);
    await setPads(page, [radio()]);
    await page.waitForTimeout(100);
    await setPads(page, [radio({ 5: 1 })]);
    await page.waitForTimeout(100);
    expect(await startTime()).toBe(0);
    expect(await paused(page)).toBe(false);
    await waitForFlightReady(page);
    await page.waitForTimeout(300);
    expect(await paused(page)).toBe(false);
    await setPads(page, [radio()]);
    await page.waitForTimeout(200);
    expect(await paused(page)).toBe(false);
    await setPads(page, [radio({ 5: 1 })]);
    await expect(page.locator('#pause-overlay')).toHaveClass(/show/);
  });
});

test.describe('握法（無硬體）', () => {
  test('換握法：提示跟著換、套用手把預設、說明卡跟著換，重新整理後還記得', async ({ page }) => {
    await fakePads(page, [{ id: XBOX, axes: [0, 0, 0, 0] }]);
    await guestLogin(page);
    // 預設 Mode 2：說明卡和以前一樣
    await expect(page.locator('#help-gamepad-sticks')).toHaveAttribute('data-mode', '2');
    await expect(page.locator('#help-gamepad-sticks kbd').first()).toHaveText('左桿 ↕');

    await openChannelMap(page);
    await expect(page.locator('#map-stick-mode')).toHaveValue('2');
    const hint = (id: string) => page.locator(`#map-table [data-row="${id}"] .map-hint`);
    await expect(hint('throttle')).toHaveText('左手上下');
    await page.locator('#map-stick-mode').selectOption('1');
    await expect(hint('throttle')).toHaveText('右手上下');
    await expect(hint('pitch')).toHaveText('左手上下');
    await expect(page.locator('#map-mode-apply')).toHaveText('套用 Mode 1 預設');
    // 只換提示，還沒套用：對應不變
    await expect(page.locator('#map-table [data-row="throttle"] .map-device')).toHaveText('裝置軸 2');
    await page.locator('#map-mode-apply').click();
    await expect(page.locator('#map-table [data-row="throttle"] .map-device')).toHaveText('裝置軸 4');
    await expect(page.locator('#map-status')).toContainText('Mode 1（日本手）');
    await saveAndClose(page);

    expect((await config(page)).axes).toEqual({ throttle: 3, pitch: 1, yaw: 0, roll: 2 });
    await expect(page.locator('#help-gamepad-sticks')).toHaveAttribute('data-mode', '1');
    await expect(page.locator('#help-gamepad-sticks kbd')).toHaveText(['右桿 ↕', '左桿 ↔', '左桿 ↕', '右桿 ↔']);

    await page.reload();
    await expect(page.locator('body')).toHaveClass(/gamepad-connected/);
    await expect(page.locator('#help-gamepad-sticks')).toHaveAttribute('data-mode', '1');
    expect(await page.evaluate(() => localStorage.getItem('creafly_stick_mode'))).toBe('1');
  });

  test('只換握法不套用：手把仍是 Mode 2 對應，說明卡照實際對應畫 Mode 2', async ({ page }) => {
    await fakePads(page, [{ id: XBOX, axes: [0, 0, 0, 0] }]);
    await guestLogin(page);
    await openChannelMap(page);
    await page.locator('#map-stick-mode').selectOption('3');
    await saveAndClose(page);
    expect((await config(page)).axes).toEqual({ throttle: 1, pitch: 3, yaw: 0, roll: 2 });
    await expect(page.locator('#help-gamepad-sticks')).toHaveAttribute('data-mode', '2');
    // 下次打開通道對應，握法還是剛才選的
    await openChannelMap(page);
    await expect(page.locator('#map-stick-mode')).toHaveValue('3');
    await expect(page.locator('#map-table [data-row="throttle"] .map-hint')).toHaveText('右手上下');
  });
});
