// 場景浮層的互動與讓位（版面規則見 docs/design-system.md §7）：
// - 飛行儀表：展開／收合本趟數字（記在這台裝置）
// - 活動選單：右下一顆「活動」，點開才列出足球與大亂鬥；進行中的活動直接寫在按鈕上
// - 頂列的彈出面板（關卡、設定、帳號、活動）一次只開一個
// - 觸控搖桿出現時，儀表夾在兩支搖桿中間；放不下就抬到搖桿上方
import { PortraitChrome } from './portraitChrome';

const LS_STATUS_OPEN = 'creafly_status_open';
const ENTRY_OPEN = 'entry-open';
const ACTIVITY_ACTIVE = 'activity-active';

export interface Span {
  left: number;
  right: number;
}

export class HudLayout {
  /** 儀表與搖桿圓盤之間至少留的縫（--sp-3） */
  static readonly CLEAR_PX = 12;
  /** 抬到搖桿上方時，與搖桿標籤再隔一點 */
  static readonly ABOVE_GAP_PX = 8;

  /**
   * 置中的儀表放不放得進兩支搖桿之間。
   * scene：場景寬；dock：儀表寬；left／right：兩支搖桿（含保護範圍）在場景裡的水平位置。
   */
  static dockFitsBetween(scene: number, dock: number, left: Span, right: Span): boolean {
    if (scene <= 0 || dock <= 0) return true;
    const l = scene / 2 - dock / 2;
    const r = scene / 2 + dock / 2;
    return l >= left.right + HudLayout.CLEAR_PX && r <= right.left - HudLayout.CLEAR_PX;
  }

  /** 活動選單往上開放不放得下；放不下改往左攤成一列。 */
  static entryOpenDir(toggleTop: number, menuHeight: number, headerBottom: number): 'up' | 'left' {
    return toggleTop - menuHeight - 8 >= headerBottom + 8 ? 'up' : 'left';
  }

  static init(doc: Document = document): void {
    HudLayout.initStatusToggle(doc);
    HudLayout.initEntryMenu(doc);
    HudLayout.initSinglePopover(doc);
    const scene = doc.getElementById('scene-panel');
    const view = doc.defaultView;
    if (scene && view && 'ResizeObserver' in view) {
      new ResizeObserver(() => HudLayout.apply(doc)).observe(scene);
      const status = doc.getElementById('status-hud');
      if (status) new ResizeObserver(() => HudLayout.apply(doc)).observe(status);
    }
    new MutationObserver(() => HudLayout.apply(doc)).observe(doc.body, {
      attributes: true,
      attributeFilter: ['class'],
    });
    HudLayout.apply(doc);
  }

  /** 飛行儀表：展開本趟飛行數字。展開狀態記住；降落時的綠色結算由 hud.ts 加 .settled。 */
  private static initStatusToggle(doc: Document): void {
    const hud = doc.getElementById('status-hud');
    const btn = doc.getElementById('status-more-toggle');
    if (!hud || !btn) return;
    const apply = (open: boolean): void => {
      hud.classList.toggle('open', open);
      btn.setAttribute('aria-expanded', String(open));
      btn.title = open ? '收起本趟飛行數字' : '展開本趟飛行數字';
    };
    let saved = false;
    try {
      saved = doc.defaultView?.localStorage.getItem(LS_STATUS_OPEN) === '1';
    } catch {
      saved = false;
    }
    apply(saved);
    btn.addEventListener('click', () => {
      // 降落後的綠色結算也算「已展開」：按一下就是收起
      const open = !(hud.classList.contains('open') || hud.classList.contains('settled'));
      hud.classList.remove('settled');
      apply(open);
      try {
        doc.defaultView?.localStorage.setItem(LS_STATUS_OPEN, open ? '1' : '0');
      } catch {
        /* 私密視窗：這次有效 */
      }
    });
  }

  /** 右下活動選單：開合、選了就收、點外面收；進行中的活動寫在按鈕上。 */
  private static initEntryMenu(doc: Document): void {
    const group = doc.getElementById('entry-group');
    const toggle = doc.getElementById('entry-drawer-toggle');
    const drawer = doc.getElementById('entry-drawer');
    const label = doc.getElementById('entry-toggle-label');
    const icon = toggle?.querySelector<HTMLElement>('.entry-toggle-ic');
    if (!group || !toggle || !drawer || !label) return;
    const defaultIcon = icon?.innerHTML ?? '';

    const setOpen = (open: boolean): void => {
      if (open) HudLayout.placeEntryMenu(doc);
      doc.body.classList.toggle(ENTRY_OPEN, open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.title = open ? '收合活動選單' : '活動：足球、大亂鬥';
    };

    toggle.addEventListener('click', (event) => {
      event.stopPropagation();
      setOpen(!doc.body.classList.contains(ENTRY_OPEN));
    });
    // 選了一項就收起（進出活動的動作照舊由各自的按鈕處理）
    drawer.addEventListener('click', (event) => {
      if ((event.target as Element | null)?.closest('.entry-btn')) setOpen(false);
    });
    doc.addEventListener('click', (event) => {
      if (!doc.body.classList.contains(ENTRY_OPEN)) return;
      if (group.contains(event.target as Node)) return;
      setOpen(false);
    });
    doc.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && doc.body.classList.contains(ENTRY_OPEN)) setOpen(false);
    });

    // 活動進行中：按鈕換成該活動的名稱與顏色（各活動自己切 .active，這裡只看結果）
    const syncLive = (): void => {
      const active = drawer.querySelector<HTMLElement>('.entry-btn.active');
      doc.body.classList.toggle(ACTIVITY_ACTIVE, !!active);
      toggle.classList.toggle('is-live', !!active);
      if (active) {
        const name = active.querySelector('span:not(.btn-ic)')?.textContent?.trim() ?? '活動';
        label.textContent = `${name}中`;
        const c = doc.defaultView?.getComputedStyle(active).getPropertyValue('--entry-c').trim();
        if (c) toggle.style.setProperty('--entry-c', c);
        const activeIcon = active.querySelector('.btn-ic');
        if (icon && activeIcon) icon.innerHTML = activeIcon.innerHTML;
      } else {
        label.textContent = '活動';
        toggle.style.removeProperty('--entry-c');
        if (icon) icon.innerHTML = defaultIcon;
      }
    };
    new MutationObserver(syncLive).observe(drawer, { subtree: true, attributes: true, attributeFilter: ['class'] });
    syncLive();
  }

  /** 選單往上開放不下（矮橫式、活動鈕被抬到搖桿上方）就往左攤成一列 */
  static placeEntryMenu(doc: Document): void {
    const group = doc.getElementById('entry-group');
    const toggle = doc.getElementById('entry-drawer-toggle');
    const drawer = doc.getElementById('entry-drawer');
    if (!group || !toggle || !drawer) return;
    const count = drawer.querySelectorAll('.entry-btn').length;
    // 選單是 absolute、平常 display:none，用固定高度估：每項 40 + 間距 4 + 內距 16 + 框 2
    const menuHeight = count * 40 + Math.max(0, count - 1) * 4 + 18;
    const headerBottom = doc.getElementById('header')?.getBoundingClientRect().bottom ?? 56;
    const top = toggle.getBoundingClientRect().top;
    group.dataset['openDir'] = HudLayout.entryOpenDir(top, menuHeight, headerBottom);
  }

  /** 頂列的彈出面板一次只開一個：點了其中一個的觸發鈕，其他的先收起來 */
  private static initSinglePopover(doc: Document): void {
    const groups: Array<{ root: () => HTMLElement | null; close: () => void }> = [
      {
        root: () => doc.getElementById('level-selector'),
        close: () => doc.getElementById('level-selector')?.classList.remove('open'),
      },
      {
        root: () => doc.getElementById('header-more'),
        close: () => {
          doc.getElementById('header-more')?.classList.remove('open');
          doc.getElementById('header-more-btn')?.setAttribute('aria-expanded', 'false');
        },
      },
      {
        root: () => doc.getElementById('player-hud'),
        close: () => doc.getElementById('player-hud')?.classList.remove('open'),
      },
      {
        root: () => doc.getElementById('entry-group'),
        close: () => {
          doc.body.classList.remove(ENTRY_OPEN);
          doc.getElementById('entry-drawer-toggle')?.setAttribute('aria-expanded', 'false');
        },
      },
    ];
    doc.addEventListener(
      'click',
      (event) => {
        const target = event.target as Node | null;
        if (!target) return;
        const owner = groups.find((g) => g.root()?.contains(target));
        if (!owner) return;
        groups.forEach((g) => {
          if (g !== owner) g.close();
        });
        // 直式抽屜：點了抽屜以外的彈出鈕（例如右下活動）就先收起抽屜
        const tools = doc.getElementById('header-tools');
        if (!tools?.contains(target)) PortraitChrome.closeMenu();
      },
      true,
    );
    // Esc 收起關卡選單（設定、活動、抽屜各自處理）
    doc.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') doc.getElementById('level-selector')?.classList.remove('open');
    });
  }

  /** 觸控搖桿出現時把儀表放到兩支搖桿中間，放不下就抬到搖桿上方（寫入 --dock-bottom）。 */
  static apply(doc: Document): void {
    HudLayout.placeDockMetrics(doc);
    HudLayout.placeToast(doc);
  }

  /** 提示訊息（toast）永遠疊在飛行儀表上方：儀表會因真實物理、展開本趟數字變高 */
  static placeToast(doc: Document): void {
    const root = doc.documentElement;
    const view = doc.defaultView;
    const dock = doc.getElementById('status-hud');
    if (!view || !dock) return;
    const r = dock.getBoundingClientRect();
    if (r.height < 2 || dock.offsetParent === null) {
      root.style.removeProperty('--toast-bottom');
      return;
    }
    root.style.setProperty('--toast-bottom', `${Math.round(view.innerHeight - r.top + HudLayout.CLEAR_PX)}px`);
  }

  private static placeDockMetrics(doc: Document): void {
    const root = doc.documentElement;
    const view = doc.defaultView;
    const scene = doc.getElementById('scene-panel');
    const dock = doc.getElementById('status-hud');
    const body = doc.body;
    if (!view || !scene || !dock || !body) return;
    const sticks =
      body.classList.contains('touch-joysticks') &&
      !body.classList.contains('gamepad-connected') &&
      !body.classList.contains('ble-connected');
    // 直式手機的位置寫死在 style.css（儀表在左、活動在右，都停在操控帶上緣）
    if (!sticks || PortraitChrome.isPortraitPhone(view.innerWidth, view.innerHeight)) {
      root.style.removeProperty('--dock-bottom');
      root.style.removeProperty('--dock-left');
      return;
    }
    const left = doc.getElementById('joystick-left');
    const right = doc.getElementById('joystick-right');
    if (!left || !right) return;
    const sr = scene.getBoundingClientRect();
    const lr = left.getBoundingClientRect();
    const rr = right.getBoundingClientRect();
    if (sr.width < 2 || lr.width < 2 || rr.width < 2) return;
    const stickBottom = sr.bottom - lr.bottom;
    const leftSpan = { left: lr.left - sr.left, right: lr.right - sr.left };
    const rightSpan = { left: rr.left - sr.left, right: rr.right - sr.left };
    const center = HudLayout.dockCenter(sr.width, dock.offsetWidth, leftSpan, rightSpan);
    if (center !== null) {
      root.style.setProperty('--dock-bottom', `${Math.round(stickBottom)}px`);
      root.style.setProperty('--dock-left', `${Math.round(center)}px`);
      return;
    }
    // 放不下：抬到搖桿上方、回到場景正中（搖桿標籤在圓盤上方 --sp-5 = 24px）
    const above = sr.bottom - Math.min(lr.top, rr.top) + 24 + HudLayout.ABOVE_GAP_PX;
    root.style.setProperty('--dock-bottom', `${Math.round(above)}px`);
    root.style.removeProperty('--dock-left');
  }

  /**
   * 儀表夾在兩支搖桿中間時的水平中心（場景座標）：先試場景正中，
   * 右桿被活動鈕擠進來時改放在兩桿空隙的正中。放不下回 null。
   */
  static dockCenter(scene: number, dock: number, left: Span, right: Span): number | null {
    if (HudLayout.dockFitsBetween(scene, dock, left, right)) return scene / 2;
    const gapLeft = left.right + HudLayout.CLEAR_PX;
    const gapRight = right.left - HudLayout.CLEAR_PX;
    if (gapRight - gapLeft >= dock) return (gapLeft + gapRight) / 2;
    return null;
  }
}
