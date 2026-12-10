import { t } from '../i18n/i18n';
import type { Tracking } from '../usage/consent';
import { h } from './dom';

/**
 * One-time bar at the bottom asking to allow usage statistics (nothing is sent before "Allow").
 * Gone once answered; the choice can be changed in the help's disclaimer.
 */
export function createConsentBanner(tracking: Tracking, more: () => void): void {
  if (!tracking.enabled || tracking.consent() !== null) return;
  const bar = h('div', { class: 'consent-bar', role: 'region' });
  const answer = (c: 'granted' | 'denied') => {
    tracking.setConsent(c);
    bar.remove();
  };
  bar.append(
    h('span', {}, t('consent.text'), ' ', h('a', { href: '#', onclick: (e: Event) => { e.preventDefault(); more(); } }, t('consent.more'))),
    h('button', { onclick: () => answer('granted') }, t('consent.allow')),
    h('button', { onclick: () => answer('denied') }, t('consent.deny')),
  );
  document.body.append(bar);
}
