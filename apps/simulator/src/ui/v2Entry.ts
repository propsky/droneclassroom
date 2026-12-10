// V2「FPV 動作教練」入口：選關選單最下面一段，開新分頁到 apps/fpv（移植自 AdisonStudio/fpv-trainer，MIT）。
//
// V2 是獨立的網頁（自己的 Three.js 場景、物理、遙控器設定），不載入任何現有關卡、不寫進度，
// 所以和現有課程完全分開。開新分頁是為了不讓學生離開這一頁：房間連線、目前關卡都留著。
// 正式站由 build:pages 把它放在 /v2/；開發時是另一個 Vite（5176）。
import { iconHtml } from './icons';

export const V2_DEV_PORT = 5176;

export interface V2Where {
  dev: boolean;
  /** 模擬器的 import.meta.env.BASE_URL（正式站是 '/'） */
  base: string;
  protocol: string;
  hostname: string;
}

export function v2Url(w: V2Where): string {
  if (w.dev) return `${w.protocol}//${w.hostname}:${V2_DEV_PORT}/`;
  const base = w.base.endsWith('/') ? w.base : `${w.base}/`;
  return `${base}v2/`;
}

export function currentV2Url(): string {
  return v2Url({
    dev: import.meta.env.DEV,
    base: import.meta.env.BASE_URL,
    protocol: location.protocol,
    hostname: location.hostname,
  });
}

/**
 * 選關選單裡的 V2 段落：一個章名標題＋一顆按鈕。
 * 按鈕沿用 .level-btn 外觀（搖桿選單也能選到），但沒有 data-level，進度勾勾和授權鎖都不會套到它。
 */
export function buildV2Section(onOpen: () => void): HTMLElement[] {
  const title = document.createElement('div');
  title.className = 'level-chapter-title level-v2-title';
  title.textContent = 'V2 · FPV 動作教練（試行）';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'level-v2-open';
  btn.className = 'level-btn level-v2-btn';
  btn.title = '開新分頁：懸停、定高、直線、側飛、轉彎、繞圈、降落等基本功，以及翻滾、空翻等特技（需要遙控器或鍵盤）';
  btn.insertAdjacentHTML('beforeend', iconHtml('external-link'));
  const label = document.createElement('span');
  label.textContent = '開啟 FPV 動作教練（新分頁）';
  btn.appendChild(label);
  btn.addEventListener('click', onOpen);
  return [title, btn];
}
