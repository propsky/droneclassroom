import { expect, test, type Page } from '@playwright/test';
import { skipOnboarding } from './helpers';

/**
 * 版面分區守門（docs/design-system.md §7）：各種裝置、手動／程式模式下，
 * 畫面上看得到的浮層不能互相重疊、不能超出畫面，頂列三欄也不能疊字。
 * 新增浮層卻沒放進分區，這支會先擋下來。
 */

interface Box {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

const DEVICES = [
  { name: '桌機 1440×900', width: 1440, height: 900, touch: false },
  { name: '筆電 1280×720', width: 1280, height: 720, touch: false },
  { name: '小筆電 1024×700', width: 1024, height: 700, touch: false },
  { name: 'iPad 橫式 1180×820', width: 1180, height: 820, touch: true },
  { name: 'iPad 直式 820×1180', width: 820, height: 1180, touch: true },
  { name: '手機橫式 844×390', width: 844, height: 390, touch: true },
  { name: '手機直式 390×844', width: 390, height: 844, touch: true },
  { name: '小手機 360×740', width: 360, height: 740, touch: true },
];

/** 場景浮層：搖桿含上方標籤（24px）一起算 */
async function floatingBoxes(page: Page): Promise<Box[]> {
  return page.evaluate(() => {
    const ids = ['task-stack', 'help-hud', 'status-hud', 'entry-drawer-toggle', 'joystick-left', 'joystick-right'];
    const out: Box[] = [];
    for (const id of ids) {
      const el = document.getElementById(id);
      if (!el) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      let r = el.getBoundingClientRect();
      if (id === 'task-stack') {
        // 堆疊本身是透明容器：用裡面看得到的卡片
        const cards = Array.from(el.children).filter((c) => (c as HTMLElement).offsetParent !== null && getComputedStyle(c).display !== 'none');
        if (cards.length === 0) continue;
        const rs = cards.map((c) => c.getBoundingClientRect());
        const top = Math.min(...rs.map((b) => b.top));
        const left = Math.min(...rs.map((b) => b.left));
        const bottom = Math.max(...rs.map((b) => b.bottom));
        const right = Math.max(...rs.map((b) => b.right));
        r = new DOMRect(left, top, right - left, bottom - top);
      }
      if (r.width < 2 || r.height < 2) continue;
      const label = id.startsWith('joystick') ? 24 : 0;
      out.push({ id, x: r.left, y: r.top - label, w: r.width, h: r.height + label });
    }
    return out;
  });
}

function overlaps(a: Box, b: Box): boolean {
  // 1px 容差：相鄰邊框不算重疊
  return a.x < b.x + b.w - 1 && a.x + a.w > b.x + 1 && a.y < b.y + b.h - 1 && a.y + a.h > b.y + 1;
}

async function expectClean(page: Page, label: string): Promise<void> {
  const vp = page.viewportSize()!;
  const header = await page.locator('#header').boundingBox();
  const boxes = await floatingBoxes(page);
  for (const b of boxes) {
    expect(b.x, `${label}：${b.id} 超出左緣`).toBeGreaterThanOrEqual(-1);
    expect(b.x + b.w, `${label}：${b.id} 超出右緣`).toBeLessThanOrEqual(vp.width + 1);
    expect(b.y + b.h, `${label}：${b.id} 超出下緣`).toBeLessThanOrEqual(vp.height + 1);
    expect(b.y, `${label}：${b.id} 壓到頂列`).toBeGreaterThanOrEqual(header!.y + header!.height - 1);
  }
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      expect(overlaps(boxes[i]!, boxes[j]!), `${label}：${boxes[i]!.id} 與 ${boxes[j]!.id} 重疊`).toBe(false);
    }
  }
  // 頂列三欄不疊字、不超出
  const cols = await page.evaluate(() =>
    ['.header-left', '.header-center', '.header-right', '#portrait-menu-btn']
      .map((sel) => document.querySelector<HTMLElement>(`#header ${sel}`))
      .filter((el): el is HTMLElement => !!el && el.offsetParent !== null && getComputedStyle(el).display !== 'none')
      .map((el) => {
        // 中欄撐滿格子：取裡面實際內容的範圍
        const target = el.classList.contains('header-center') ? (el.firstElementChild as HTMLElement) : el;
        const r = target.getBoundingClientRect();
        return { id: el.className || el.id, x: r.left, y: r.top, w: r.width, h: r.height, over: el.scrollWidth > el.clientWidth + 1 };
      }),
  );
  for (const c of cols) {
    expect(c.over, `${label}：頂列 ${c.id} 內容被擠出`).toBe(false);
    expect(c.x + c.w, `${label}：頂列 ${c.id} 超出右緣`).toBeLessThanOrEqual(vp.width + 1);
  }
  for (let i = 0; i < cols.length; i++) {
    for (let j = i + 1; j < cols.length; j++) {
      expect(overlaps(cols[i]!, cols[j]!), `${label}：頂列 ${cols[i]!.id} 與 ${cols[j]!.id} 疊在一起`).toBe(false);
    }
  }
}

async function enter(page: Page, query = ''): Promise<void> {
  await page.goto(`/${query}`);
  await expect(page.locator('#login-modal')).toBeVisible();
  await page.fill('#login-name', '版面');
  await page.locator('.emoji-btn[data-emoji="🐯"]').click();
  await page.locator('#login-start').click();
  await page.locator('#level-intro-start').click({ timeout: 15_000 });
  await expect(page.locator('#level-intro')).toBeHidden();
  await page.waitForTimeout(400);
}

for (const d of DEVICES) {
  test.describe(`版面分區：${d.name}`, () => {
    test.use({ viewport: { width: d.width, height: d.height }, hasTouch: d.touch, isMobile: false });

    test.beforeEach(async ({ page }) => {
      await skipOnboarding(page);
    });

    test('手動模式浮層不重疊、不出界；設定與活動選單打得開', async ({ page }) => {
      await enter(page, d.touch ? '?joystick=1' : '');
      await expectClean(page, '手動');

      // 展開儀表（本趟數字）也不能壓到別人
      await page.locator('#status-more-toggle').click();
      await page.waitForTimeout(200);
      await expectClean(page, '儀表展開');
      await page.locator('#status-more-toggle').click();

      // 設定（直式在選單抽屜裡）
      const menu = page.locator('#portrait-menu-btn');
      if (await menu.isVisible()) await menu.click();
      else await page.locator('#header-more-btn').click();
      await expect(page.locator('#view-btn')).toBeVisible();
      await expect(page.locator('#mute-btn')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('#view-btn')).toBeHidden();

      // 活動選單
      await page.locator('#entry-drawer-toggle').click();
      await expect(page.locator('#arena-btn')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('#arena-btn')).toBeHidden();
    });

    test('程式模式浮層不重疊、積木區看得到', async ({ page }) => {
      await enter(page, d.touch ? '?joystick=1' : '');
      await page.locator('#mode-mp-toggle').click();
      await expect(page.locator('body')).toHaveClass(/mode-program/);
      await expect(page.locator('#blockly-panel')).toBeVisible();
      await expect(page.locator('#btn-run')).toBeVisible();
      await page.waitForTimeout(400);
      const portraitTabs = page.locator('#program-tabs');
      if (await portraitTabs.isVisible()) {
        // 手機直式：積木分頁蓋住場景；切到飛行畫面才看場景浮層
        await page.locator('#program-tab-scene').click();
        await expect(page.locator('#blockly-panel')).toBeHidden();
      }
      await expectClean(page, '程式');
    });
  });
}
