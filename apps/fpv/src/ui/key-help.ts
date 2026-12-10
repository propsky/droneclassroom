import { t } from '../i18n/i18n';
import { KEY_HELP } from '../input/keyboard';
import { byId, h } from './dom';

/** "No controller: keyboard fallback" card on the external view; collapses to a small button. */
export function createKeyHelp(): (visible: boolean) => void {
  const root = byId('key-help');
  let collapsed = false;
  const body = h('div', {},
    ...KEY_HELP.map(([keys, action]) => h('div', {}, ...keys.split(' ').map((k) => h('kbd', {}, k)), t(action))),
    h('p', {}, t('keys.note')));
  const toggle = h('button', { class: 'mini', onclick: () => {
    collapsed = !collapsed;
    sync();
  } });
  const title = h('h3', {}, `${t('keys.title')} `, toggle);
  const sync = () => {
    body.hidden = collapsed;
    title.firstChild!.textContent = `${t(collapsed ? 'keys.short' : 'keys.title')} `;
    toggle.textContent = t(collapsed ? 'keys.expand' : 'keys.collapse');
  };
  root.append(title, body);
  sync();
  return (visible) => {
    root.hidden = !visible;
  };
}
