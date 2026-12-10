// V2「FPV 動作教練」在同一頁全螢幕打開（同網域 iframe），蓋在模擬器上面。
// 打開期間模擬器整個停下（不跑物理、不渲染、不讀搖桿，馬達聲靜音），省下一份 GPU、也不會兩邊同時吃遙控器；
// 關掉就從原本的關卡、原本的狀態繼續。V2 左上「← CREAFLY」會用 postMessage 通知這裡關掉。
import { currentV2Url, v2SkillUrl } from './v2Entry';

let overlay: HTMLElement | null = null;
const listeners = new Set<(open: boolean) => void>();

export const isV2Open = (): boolean => overlay !== null;

/** 開關時通知（主迴圈暫停、馬達聲、選單進度重畫）。 */
export function onV2Toggle(fn: (open: boolean) => void): void {
  listeners.add(fn);
}

function emit(open: boolean): void {
  for (const fn of listeners) fn(open);
}

let listening = false;
/** V2 左上「← CREAFLY」送來的關閉通知（只收同網域、而且是這個 iframe 送的）。第一次打開才掛，模組載入時不碰 window。 */
function listen(): void {
  if (listening) return;
  listening = true;
  window.addEventListener('message', (e: MessageEvent) => {
    if (e.origin !== location.origin || !overlay) return;
    const frame = overlay.querySelector('iframe');
    if (e.source !== frame?.contentWindow) return;
    const d = e.data as { type?: unknown; action?: unknown } | null;
    if (d?.type === 'creafly-v2' && d.action === 'close') closeV2();
  });
}

export function openV2(skill: string | null): void {
  listen();
  closeV2();
  const el = document.createElement('div');
  el.id = 'v2-overlay';
  el.className = 'v2-overlay';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'V2 FPV 動作教練');
  const frame = document.createElement('iframe');
  frame.id = 'v2-frame';
  frame.title = 'V2 FPV 動作教練';
  frame.src = v2SkillUrl(currentV2Url(), skill);
  frame.allow = 'gamepad; fullscreen; autoplay';
  el.appendChild(frame);
  document.body.appendChild(el);
  document.body.classList.add('v2-open');
  overlay = el;
  frame.addEventListener('load', () => frame.contentWindow?.focus());
  emit(true);
}

export function closeV2(): void {
  if (!overlay) return;
  overlay.remove(); // 連同 iframe 一起丟掉：V2 的 WebGL 與記憶體立刻釋放
  overlay = null;
  document.body.classList.remove('v2-open');
  emit(false);
}

