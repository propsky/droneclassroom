import { expect, test, type Page } from '@playwright/test';

// V2（FPV 動作教練）在瀏覽器裡真的能玩：每個技巧都能從網址開起來、示範飛完而且「通過」、沒有網頁錯誤，
// 鍵盤能 arm、推油門起飛。
// 技巧的判定本身由 apps/fpv 的契約測試逐一驗證（每個技巧、每個方向）；這裡驗的是畫面、3D、時間軸接起來。
// 平常只跑每一級挑一個；V2_ALL_SKILLS=1 跑全部 63 個（只在 Chromium，約 10 分鐘）。

const V2 = 'http://localhost:5176/';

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
  await expect(page.locator('#osd-arm')).toContainText('ARMED');
  const before = await alt.textContent();
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1500);
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(1000);
  await expect(alt).not.toHaveText(before ?? '');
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
  await expect(page.locator('#conn-pill')).toHaveText('Connected');
  await expect(page.locator('#conn-device')).toContainText('Pocket');
  const prompt = page.locator('dialog.cal-prompt');
  await expect(prompt).toHaveAttribute('open', '');
  await expect(prompt).toContainText('偵測到遙控器尚未校正');
  await prompt.getByRole('button', { name: '開始校正' }).click();
  await expect(page.locator('dialog[open] h2', { hasText: '遙控器校正' })).toBeVisible();
  expect(errors).toEqual([]);
});
