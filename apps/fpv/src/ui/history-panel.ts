import { t } from '../i18n/i18n';
import type { Attempt, AttemptLog } from '../training/attempt-log';
import { exportAttempts, parseAttempts } from '../training/attempt-file';
import { byId, h } from './dom';

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * Attempt history (spec: 歷史清單、選取回放), newest first, with trajectory export/import and clear.
 * `onClear`: told after the list was emptied (e.g. to leave a replay of a cleared attempt).
 */
export function createHistoryPanel(log: AttemptLog, onSelect: (a: Attempt) => void, onClear: () => void): (attempts: readonly Attempt[], selected: Attempt | null) => void {
  const root = byId('history-panel');
  const list = h('ol', { reversed: true });
  const msg = h('p', { class: 'muted' });
  const file = h('input', { type: 'file', accept: 'application/json,.json' });
  file.hidden = true;
  const load = (text: string) => {
    try {
      const added = parseAttempts(text).map((a) => log.add(a, true));
      msg.textContent = t('history.importDone', { n: added.length });
      onSelect(added[0]!);
    } catch (e) {
      console.error('Trajectory import failed', e);
      msg.textContent = t('history.importFail', { reason: e instanceof Error ? e.message : String(e) });
    }
  };
  file.addEventListener('change', () => {
    const chosen = file.files?.[0];
    file.value = '';
    chosen?.text().then(load, (e: unknown) => (msg.textContent = t('history.importFail', { reason: String(e) })));
  });
  const clear = h('button', { onclick: () => {
    if (!log.all.length || !window.confirm(t('history.clearConfirm'))) return;
    log.clear();
    msg.textContent = '';
    onClear();
  } }, t('history.clear'));
  // Title, buttons and messages on one line; the list fills the rest of the panel and scrolls.
  const head = h('div', { class: 'history-head' }, h('h2', {}, t('history.title')),
    h('button', { onclick: () => file.click() }, t('history.import')),
    h('button', { onclick: () => log.all.length && download('fpv-trainer-history.json', exportAttempts(log.all)) }, t('history.exportAll')), clear, file, msg);
  root.append(head, h('p', { class: 'muted' }, t('history.note')), list);
  let shownLast: Attempt | null | undefined;
  let shownSel: Attempt | null = null;
  return (attempts, selected) => {
    const last = attempts.at(-1) ?? null;
    if (last === shownLast && selected === shownSel) return;
    shownLast = last;
    shownSel = selected;
    clear.disabled = !attempts.length;
    list.replaceChildren(...[...attempts].reverse().map((a) => {
      const save = h('button', { class: 'history-save', title: t('history.exportOne'), onclick: (e: Event) => {
        e.stopPropagation(); // exporting is not selecting
        download(`fpv-trainer-${a.id}.json`, exportAttempts([a]));
      } }, '⤓');
      const li = h('li', { onclick: () => onSelect(a), class: a === selected ? 'on' : '' }, save, ` ${a.label}`);
      return li;
    }));
    if (!attempts.length) list.replaceChildren(h('li', { class: 'muted' }, t('history.empty')));
  };
}
