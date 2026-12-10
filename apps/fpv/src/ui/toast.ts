import { h } from './dom';

/** Non-fatal message the user can act on (bad settings, impossible configuration). */
export function toast(): (text: string) => void {
  const el = h('div', { class: 'fatal' });
  el.hidden = true;
  document.body.append(el);
  let timer = 0;
  return (text) => {
    el.textContent = text;
    el.hidden = false;
    clearTimeout(timer);
    timer = window.setTimeout(() => (el.hidden = true), 8000);
  };
}
