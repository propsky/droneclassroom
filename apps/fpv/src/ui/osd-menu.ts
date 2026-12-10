import { t, type UiKey } from '../i18n/i18n';
import type { KeyValueStore } from '../input/profile-store';
import { byId, h } from './dom';

const KEY = 'creafly-v2.osd'; // 關掉的 OSD 項目

/** CREAFLY：可以個別開關的 OSD 項目（像 Betaflight 的 OSD 設定頁）。 */
export const OSD_ITEMS = [
  { id: 'throttle', el: 'osd-throttle', label: 'osd.item.throttle' },
  { id: 'battery', el: 'osd-bat', label: 'osd.item.battery' },
  { id: 'arm', el: 'osd-arm', label: 'osd.item.arm' },
  { id: 'alt', el: 'osd-alt', label: 'osd.item.alt' },
  { id: 'lap', el: 'osd-lap', label: 'osd.item.lap' },
  { id: 'crosshair', el: 'osd-crosshair', label: 'osd.item.crosshair' },
  { id: 'rot', el: 'osd-rot', label: 'osd.item.rot' },
  { id: 'time', el: 'osd-time', label: 'osd.item.time' },
] as const satisfies readonly { id: string; el: string; label: UiKey }[];

export type OsdItem = (typeof OSD_ITEMS)[number]['id'];

/** 讀存起來的設定（壞掉或沒有＝全部顯示）。 */
export function loadHiddenOsd(storage: KeyValueStore | null): Set<OsdItem> {
  try {
    const raw = JSON.parse(storage?.getItem(KEY) ?? '[]') as unknown;
    const ids = OSD_ITEMS.map((i) => i.id) as readonly string[];
    return new Set(Array.isArray(raw) ? (raw.filter((v) => typeof v === 'string' && ids.includes(v)) as OsdItem[]) : []);
  } catch {
    return new Set();
  }
}

/**
 * FPV 畫面底下的「OSD ▾」：勾掉的項目不顯示（用 visibility，不動各項目自己的 hidden，例如沒開電池時的電壓）。
 * 刻度（姿態線、航向帶）仍是旁邊的「刻度」勾選框。
 */
export function createOsdMenu(storage: KeyValueStore | null): void {
  const hidden = loadHiddenOsd(storage);
  const apply = () => {
    for (const item of OSD_ITEMS) byId(item.el).style.visibility = hidden.has(item.id) ? 'hidden' : '';
  };
  const boxes = OSD_ITEMS.map((item) => {
    const box = h('input', { type: 'checkbox' });
    box.checked = !hidden.has(item.id);
    box.addEventListener('change', () => {
      if (box.checked) hidden.delete(item.id);
      else hidden.add(item.id);
      storage?.setItem(KEY, JSON.stringify([...hidden]));
      apply();
    });
    return h('label', {}, box, ` ${t(item.label)}`);
  });
  byId('osd-menu').append(h('summary', {}, 'OSD ▾'), h('div', { class: 'menu-body' }, ...boxes, h('p', { class: 'muted' }, t('osd.menuNote'))));
  apply();
}
