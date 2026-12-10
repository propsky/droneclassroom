import { expect, test, type Page } from '@playwright/test';

// V2（FPV 動作教練）在瀏覽器裡真的能玩：每個技巧都能從網址開起來、示範飛完而且「通過」、沒有網頁錯誤，
// 鍵盤能 arm、推油門起飛。
// 技巧的判定本身由 apps/fpv 的契約測試逐一驗證（每個技巧、每個方向）；這裡驗的是畫面、3D、時間軸接起來。
// 平常只跑每一級挑一個；V2_ALL_SKILLS=1 跑全部 63 個（只在 Chromium，約 10 分鐘）。

const V2 = 'http://localhost:5176/v2/';

/** apps/fpv/src/skills/catalog.ts 裡能飛的技巧（Coin Toss 等 3 個原專案標為「規劃中」，不能飛） */
const ALL: readonly string[] = [
  'hover', 'altitude', 'line', 'speed', 'sideways', 'reverse', 'turns', 'circle', 'landing',
  'half-roll', 'roll', 'double-roll', 'backflip', 'frontflip', 'double-backflip', 'half-yaw', 'yaw-spin',
  'barrel-roll', 'dive', 'reverse-dive', 'stall', 'flare', 'tornado-dive', 'look-back', 'flippy-floppy', 'cali-slide',
  'split-s', 'reverse-split-s', 'immelmann', 'power-loop', 'orbit', 'knife-edge', 'butter-knife', 'tic-toc', 'rewind',
  'throw-back', 'reverse-power-loop', 'sideways-power-loop', 'corkscrew', 'wacky-roll', 'sideways-rewind', 'shove-it',
  'inverted-yaw-spin', 'juicy-flick', 'matty-flip', 'double-flip-matty', 'roll-matty', 'rodeo-flip', 'hurricane-flip',
  'makita-flip', 'laser-flip', 'vanny-roll', 'sick-flip', 'knife-edge-roll', 'tidwell-flip', 'knife-edge-back-flip',
  'trippy-spin', 'trippy-spin-direction-change', 'trippy-spin-front-flip', 'trippy-spin-back-flip', 'rubik-s-cube',
  'inverted-yaw-spin-tic-toc', 'double-flip-inverted-yaw-spin',
];
/** 每一級一個（含左右的、有分段的、路線型的） */
const SAMPLE: readonly string[] = ['hover', 'sideways', 'backflip', 'power-loop', 'matty-flip', 'trippy-spin'];

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

const all = process.env['V2_ALL_SKILLS'] === '1';

test.describe('V2 每個技巧的示範都能飛完並通過', () => {
  test.describe.configure({ mode: 'parallel' });
  // 全部技巧只在 Chromium 跑（Edge 也是 chromium 引擎，靠 --project 挑）
  test.skip(({ browserName }) => all && browserName !== 'chromium', '全部技巧只在 Chromium 跑');

  for (const id of all ? ALL : SAMPLE) {
    test(id, async ({ page }) => {
      test.setTimeout(150_000);
      const errors = watchErrors(page);
      await page.goto(`${V2}?lang=zh-TW&skill=${id}&mode=demo&speed=2&start=1`);
      await expect(page.locator('#skill-menu summary')).toBeVisible();
      // 選到的就是這個技巧（網址會留著 skill=）
      expect(new URL(page.url()).searchParams.get('skill')).toBe(id);
      const verdict = page.locator('#metrics .verdict');
      await expect(verdict).toBeVisible({ timeout: 120_000 });
      await expect(verdict).toHaveText('達標', { timeout: 120_000 });
      await expect(verdict).toHaveClass(/ok/);
      expect(errors).toEqual([]);
    });
  }
});

test('鍵盤：Space arm、W 推油門，無人機離開起始點', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(`${V2}?lang=zh-TW&skill=hover&mode=practice&start=1`);
  await expect(page.locator('#input-source')).toContainText('鍵盤');
  const alt = page.locator('#osd-alt');
  await expect(alt).toContainText('m');
  await page.locator('#ext-canvas').click();
  await page.keyboard.press('Space');
  await expect(page.locator('#osd-arm')).toHaveText(/^已解鎖/);
  const before = await alt.textContent();
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1500);
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(1000);
  await expect(alt).not.toHaveText(before ?? '');
  expect(errors).toEqual([]);
});

// 使用者回報：切走再回來（失焦會 disarm）、先按 W 和方向鍵 → 不會動，Space 也 arm 不起來（油門已被 W 推高）
test('自由飛行：失焦回來先按 W，畫面中間會提示；按 Space 就能 arm，再按 W 起飛', async ({ page, context }) => {
  const errors = watchErrors(page);
  await page.goto(`${V2}?lang=zh-TW`);
  await page.locator('dialog#about .actions button').click();
  const hint = page.locator('#creafly-key-hint');
  const arm = page.locator('#osd-arm');
  await expect(hint).toBeVisible();
  await expect(hint).toContainText('按 Space 解鎖');

  const other = await context.newPage();
  await other.goto('about:blank');
  await other.bringToFront();
  await page.waitForTimeout(300);
  await page.bringToFront();
  await page.locator('#ext-canvas').click();

  // 還沒 arm：W 和方向鍵都不會讓它飛，提示一直在
  await page.keyboard.down('KeyW');
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(1200);
  await page.keyboard.up('KeyW');
  await page.keyboard.up('ArrowUp');
  await expect(arm).toHaveText(/^未解鎖/);
  await expect(hint).toContainText('按 Space 解鎖');

  // 油門已被推高也一樣：按一次 Space 就 arm（油門歸零），提示換成「按住 W」
  await page.keyboard.press('Space');
  await expect(arm).toHaveText(/^已解鎖/);
  await expect(hint).toContainText('按住 W');
  await expect(page.locator('#osd-throttle')).toHaveText(/油門\s+0%/);

  await page.keyboard.down('KeyW');
  await expect(hint).toBeHidden({ timeout: 3000 });
  // 按住 W 直到離地（機器忙時幀率低，用輪詢不用固定等待）
  const alt = async () => Number((await page.locator('#osd-alt').innerText()).match(/[\d.]+/)?.[0]);
  await expect.poll(alt, { timeout: 15_000 }).toBeGreaterThan(0.5);
  await page.keyboard.up('KeyW');
  expect(errors).toEqual([]);
});

test('接上遙控器（假的 getGamepads）：顯示已連線、跳出「尚未校正」，按「開始校正」進到校正精靈', async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript(() => {
    let t = 0;
    Object.defineProperty(Navigator.prototype, 'getGamepads', {
      configurable: true,
      value: () => {
        t += 1;
        // 遙控器有訊號：搖桿一直在動
        const wobble = Math.sin(t / 10) * 0.3;
        return [
          {
            id: 'Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)',
            index: 0,
            connected: true,
            mapping: '',
            timestamp: performance.now(),
            axes: [wobble, -wobble, wobble / 2, 0, -1, -1, -1, -1],
            buttons: Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 })),
          },
          null,
          null,
          null,
        ];
      },
    });
  });
  await page.goto(`${V2}?lang=zh-TW&skill=hover&mode=practice&start=1`);
  await expect(page.locator('#conn-pill')).toHaveText('已連線（未校正）');
  await expect(page.locator('#conn-device')).toContainText('Pocket');
  const prompt = page.locator('dialog.cal-prompt');
  await expect(prompt).toHaveAttribute('open', '');
  await expect(prompt).toContainText('偵測到遙控器尚未校正');
  await prompt.getByRole('button', { name: '開始校正' }).click();
  await expect(page.locator('dialog[open] h2', { hasText: '遙控器校正' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('遙控器的飛控模式開關：撥到下／中／上，標題列的飛控模式跟著切（自穩／半自穩／手動）', async ({ page }) => {
  const errors = watchErrors(page);
  const id = 'Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)';
  await page.addInitScript((deviceId) => {
    const w = window as unknown as { __sw: number };
    w.__sw = -1;
    const cal = (index: number) => ({ index, min: -1, center: 0, max: 1, inverted: false });
    const profile = {
      version: 1, deviceId, deadzone: 0.02,
      axisRanges: Array.from({ length: 8 }, () => ({ min: -1, center: 0, max: 1 })),
      channels: { throttle: cal(0), yaw: cal(1), pitch: cal(2), roll: cal(3) },
      arm: { kind: 'axis', index: 4, threshold: 0, onAbove: true },
      modeSwitch: { index: 5, modes: ['angle', 'horizon', 'acro'] },
    };
    localStorage.setItem(`fpv-trainer.profile:${deviceId}`, JSON.stringify(profile));
    localStorage.setItem('fpv-trainer.last-device', deviceId);
    localStorage.setItem('fpv-trainer.profile-index', JSON.stringify([deviceId]));
    let t = 0;
    Object.defineProperty(Navigator.prototype, 'getGamepads', {
      configurable: true,
      value: () => [{
        id: deviceId, index: 0, connected: true, mapping: '', timestamp: (t += 1),
        axes: [-1, 0, 0, 0, -1, w.__sw, -1, -1], // 油門收到底、沒解鎖
        buttons: Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 })),
      }, null, null, null],
    });
  }, id);
  await page.goto(`${V2}?lang=zh-TW&start=1`);
  const mode = page.locator('#flight-mode');
  await expect(mode).toHaveValue('angle');
  for (const [v, m] of [[0, 'horizon'], [1, 'acro'], [-1, 'angle']] as const) {
    await page.evaluate((x) => ((window as unknown as { __sw: number }).__sw = x), v);
    await expect(mode).toHaveValue(m);
  }
  await page.locator('#tabs button[data-tab="controller"]').click();
  await expect(page.locator('.mode-switch')).toContainText('飛控模式開關');
  await expect(page.locator('.mode-switch .sw-pos.on')).toContainText('下');
  expect(errors).toEqual([]);
});

test('摔機後：殘骸掉回地上、墜毀變成上方橫幅並提示怎麼再飛；再解鎖就能起飛（翻倒與翻龜的流程在 apps/fpv 的 wreck 測試）', async ({ page }) => {
  test.setTimeout(120_000); // 無頭瀏覽器幀率低，掉落慢
  const errors = watchErrors(page);
  await page.goto(`${V2}?lang=zh-TW&flight=acro`);
  await page.locator('dialog#about .actions button').click();
  await page.locator('#ext-canvas').click();
  const alt = async () => Number((await page.locator('#osd-alt').innerText()).match(/[\d.]+/)?.[0]);
  const hint = page.locator('#crash-hint');

  // 爬高後在空中上鎖：掉下來摔在地上（機身是正的）
  await page.keyboard.press('Space');
  await page.keyboard.down('KeyW');
  await expect.poll(alt, { timeout: 15_000 }).toBeGreaterThan(4);
  await page.keyboard.up('KeyW');
  await page.keyboard.press('Space');
  await expect(page.locator('#crash-reason')).toContainText('墜毀', { timeout: 40_000 });
  await expect(page.locator('#crash-overlay')).toHaveClass(/banner/, { timeout: 10_000 });
  await expect(hint).toContainText('已上鎖：再解鎖');
  expect(await alt()).toBeLessThan(0.5); // 沒有掛在半空

  await page.keyboard.press('Space');
  await expect(page.locator('#crash-overlay')).toBeHidden();
  await page.keyboard.down('KeyW');
  await expect.poll(alt, { timeout: 15_000 }).toBeGreaterThan(1);
  await page.keyboard.up('KeyW');
  expect(errors).toEqual([]);
});

test('穿門賽道與 OSD 自訂：開賽道後 OSD 顯示下一道門；選了招式時賽道收起來；OSD 項目勾掉會藏起來；重新整理都記得（計時的邏輯在 apps/fpv 的 race 測試）', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(`${V2}?lang=zh-TW`);
  await page.locator('dialog#about .actions button').click();
  const race = page.locator('.race-box');
  await expect(race).toBeVisible();
  await expect(page.locator('#osd-lap')).toBeHidden();
  await race.locator('label input').check();
  await expect(page.locator('#osd-lap')).toContainText('門 1/5');
  await expect(race).toContainText('穿過第 1 道門（起終點）開始計時');

  await page.locator('#osd-menu summary').click();
  await page.locator('#osd-menu label:has-text("中央準星") input').uncheck();
  await expect(page.locator('#osd-crosshair')).toHaveCSS('visibility', 'hidden');

  await page.reload(); // 說明對話框關過一次就記住了
  await expect(page.locator('#osd-lap')).toContainText('門 1/5');
  await expect(page.locator('#osd-crosshair')).toHaveCSS('visibility', 'hidden');

  await page.goto(`${V2}?lang=zh-TW&skill=hover&mode=practice`);
  await expect(race).toBeHidden();
  await expect(page.locator('#osd-lap')).toBeHidden();
  expect(errors).toEqual([]);
});
