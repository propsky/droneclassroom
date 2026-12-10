import { SPONSOR_LINKS } from '../config/sponsor';
import { t, type Key } from '../i18n/i18n';
import { SECTIONS, type Section } from './about';
import { h } from './dom';

/**
 * Floating "!" button fixed at the bottom-right (fixed size); click toggles its card: the help (each
 * section opens the help dialog there), problem reports (Google Forms, diagnostics pre-filled), and the
 * sponsor/community links.
 */
export function createSponsor(openHelp: (section: Section) => void, reports: { withFiles: () => string; plain: () => string } | null): void {
  const help = SECTIONS.map((s) => h('li', {}, h('a', { href: '#', onclick: (e: Event) => { e.preventDefault(); card.hidden = true; openHelp(s); } }, t(`help.${s}.title` as Key))));
  // a report is built when clicked, so it carries the setup and errors of that moment
  const reportItem = (icon: string, label: string, link: () => string) => h('li', {}, h('a', {
    href: '#', target: '_blank', rel: 'noopener', onclick: (e: Event) => { (e.currentTarget as HTMLAnchorElement).href = link(); card.hidden = true; },
  }, `${icon} ${label}`));
  // CREAFLY：reports 為 null 時不放回報連結；沒有贊助連結時不顯示「贊助與社群」
  const reportItems = reports ? [reportItem('📎', t('feedback.withFiles'), reports.withFiles), reportItem('📝', t('feedback.link'), reports.plain)] : [];
  const card = h('div', { class: 'sponsor-card', role: 'dialog' }, h('h3', {}, t('help.menu')), h('ul', {}, ...help, ...reportItems));
  if (SPONSOR_LINKS.length > 0) {
    card.append(h('h3', {}, t('sponsor.title')), h('ul', {}, ...SPONSOR_LINKS.map((l) => h('li', {}, h('a', { href: l.url, target: '_blank', rel: 'noopener' }, l.label)))));
  }
  card.hidden = true;
  const button = h('button', { class: 'sponsor-btn', title: t('sponsor.title'), 'aria-label': t('sponsor.title') }, '!');
  const root = h('div', { class: 'sponsor' }, card, button);
  button.addEventListener('click', () => (card.hidden = !card.hidden));
  document.addEventListener('pointerdown', (e) => {
    if (!card.hidden && !root.contains(e.target as Node)) card.hidden = true;
  });
  document.addEventListener('keydown', (e) => e.key === 'Escape' && (card.hidden = true));
  document.body.append(root);
}
