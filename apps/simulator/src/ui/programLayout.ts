// 程式模式版面：
// - 桌機／橫式：積木區與場景中間的把手可以拖曳，寬度記在這台裝置（--blockly-w）
// - 手機直式、矮橫式：「積木｜飛行畫面」分頁；按「執行」自動切到飛行畫面，切回積木時重算 Blockly 尺寸
import { bus } from '../core/events';
import { PortraitChrome } from './portraitChrome';

const LS_WIDTH = 'creafly_blockly_width';
/** 與 style.css 分頁版面同一條查詢 */
export const PROGRAM_TABS_QUERY = `${PortraitChrome.QUERY}, (orientation: landscape) and (max-height: 520px)`;
const VIEW_SCENE = 'program-view-scene';

export class ProgramLayout {
  static readonly MIN_PX = 300;
  /** 場景至少留這麼寬，不然儀表與任務卡擠不下 */
  static readonly MIN_SCENE_PX = 360;

  /** 拖曳後的積木區寬度：不小於最小值，也不把場景擠到太窄。 */
  static clampWidth(px: number, viewport: number): number {
    const max = Math.max(ProgramLayout.MIN_PX, viewport - ProgramLayout.MIN_SCENE_PX);
    return Math.round(Math.min(max, Math.max(ProgramLayout.MIN_PX, px)));
  }

  static init(doc: Document = document): void {
    ProgramLayout.initSplitter(doc);
    ProgramLayout.initTabs(doc);
  }

  /** Blockly 只在視窗 resize 時重算；拖曳把手或切分頁後補發一次 */
  private static nudgeResize(view: Window): void {
    view.requestAnimationFrame(() => view.dispatchEvent(new Event('resize')));
  }

  private static initSplitter(doc: Document): void {
    const handle = doc.getElementById('program-splitter');
    const view = doc.defaultView;
    if (!handle || !view) return;
    const root = doc.documentElement;

    try {
      const saved = Number(view.localStorage.getItem(LS_WIDTH));
      if (Number.isFinite(saved) && saved > 0) {
        root.style.setProperty('--blockly-w', `${ProgramLayout.clampWidth(saved, view.innerWidth)}px`);
      }
    } catch {
      /* 封鎖網站資料：用預設寬度 */
    }

    let dragging = false;
    let pending = 0;
    let lastPx = 0;
    const move = (clientX: number): void => {
      lastPx = ProgramLayout.clampWidth(clientX, view.innerWidth);
      if (pending) return;
      pending = view.requestAnimationFrame(() => {
        pending = 0;
        root.style.setProperty('--blockly-w', `${lastPx}px`);
        view.dispatchEvent(new Event('resize'));
      });
    };
    handle.addEventListener('pointerdown', (event) => {
      dragging = true;
      handle.setPointerCapture(event.pointerId);
      doc.body.classList.add('program-resizing');
      event.preventDefault();
    });
    handle.addEventListener('pointermove', (event) => {
      if (dragging) move(event.clientX);
    });
    const end = (event: PointerEvent): void => {
      if (!dragging) return;
      dragging = false;
      doc.body.classList.remove('program-resizing');
      if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
      if (lastPx > 0) {
        try {
          view.localStorage.setItem(LS_WIDTH, String(lastPx));
        } catch {
          /* 私密視窗：這次有效 */
        }
      }
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
    // 雙擊回到預設寬度
    handle.addEventListener('dblclick', () => {
      root.style.removeProperty('--blockly-w');
      try {
        view.localStorage.removeItem(LS_WIDTH);
      } catch {
        /* ignore */
      }
      ProgramLayout.nudgeResize(view);
    });
  }

  private static initTabs(doc: Document): void {
    const code = doc.getElementById('program-tab-code');
    const scene = doc.getElementById('program-tab-scene');
    const view = doc.defaultView;
    if (!code || !scene || !view) return;

    const show = (which: 'code' | 'scene'): void => {
      const onScene = which === 'scene';
      doc.body.classList.toggle(VIEW_SCENE, onScene);
      code.setAttribute('aria-selected', String(!onScene));
      scene.setAttribute('aria-selected', String(onScene));
      ProgramLayout.nudgeResize(view);
    };
    code.addEventListener('click', () => show('code'));
    scene.addEventListener('click', () => show('scene'));

    const tabbed = (): boolean => !!view.matchMedia?.(PROGRAM_TABS_QUERY).matches;
    // 按執行：分頁版面自動切到飛行畫面看結果
    bus.on('program-running', ({ running }) => {
      if (running && tabbed()) show('scene');
    });
    // 每次進程式模式都從積木開始
    bus.on('mode-changed', ({ mode }) => {
      if (mode === 'program') show('code');
    });
  }
}
