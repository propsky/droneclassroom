import { getLang, t, type Key } from '../i18n/i18n';
import { CHANGELOG } from '../config/changelog';
import { PLAYBACK_SPEEDS } from '../record/player';
import { filterLinks, linksText, skillLinks, type LinkOptions } from './skill-links';
import type { Tracking } from '../usage/consent';
import type { KeyValueStore } from '../input/profile-store';
import { byId, h, setText } from './dom';
import { modesHelp } from './mode-difficulty';

/**
 * The help (opened from the bottom-right "!" card) — quick start, how practice works, flight modes by difficulty, tips, shareable links — and the
 * disclaimer (spec: 頁面明示模擬限制), local-only data and licences, a link to every demo, and the change log. Opens
 * on Quick Start at the first visit (not when a link starts a demo at once).
 */
export const SECTIONS = ['start', 'practice', 'modes', 'tips', 'links', 'list', 'changes', 'about'] as const;
export type Section = (typeof SECTIONS)[number];
export const HELP_SEEN_KEY = 'fpv-trainer.helpSeen';

/** The UI's own labels, so the help names buttons and tabs exactly as they read on screen. */
const labels = () => ({
  menu: t('top.maneuver'), mode: t('top.mode'), version: t('top.version'), rotation: t('side.rotation'),
  demo: t('mode.demo'), segment: t('mode.segment'), practice: t('mode.practice'),
  radioTab: t('tab.controller'), calibrate: t('ctrl.calibrate'), settingsTab: t('tab.settings'), historyTab: t('tab.history'),
});

/** One line per item; a line starting with "?" is a link example, shown as code. */
const lines = (key: Key) => h('ul', {}, ...t(key, labels()).split('\n').map((line) => h('li', {}, line.startsWith('?') ? h('code', {}, line) : line)));

function body(section: Section, tracking: Tracking | null): Node[] {
  if (section === 'list') return linkList();
  if (section === 'modes') return modesHelp();
  if (section === 'changes') return CHANGELOG.flatMap((c) => [h('h3', {}, c.date), h('ul', {}, ...c.items.map((k) => h('li', {}, t(k))))]);
  if (section !== 'about') return [lines(`help.${section}.body` as Key)];
  return [
    h('p', { class: 'warn-text' }, t('about.disclaimer')),
    h('p', {}, t('about.data')),
    ...(tracking?.enabled ? [statistics(tracking)] : []),
    h('p', {}, t('about.license'), ' ', h('a', { href: 'LICENSES.txt', target: '_blank', rel: 'noopener' }, t('about.licenses'))),
  ];
}

/** What the statistics send, whether they are on, and a button to change it. */
function statistics(tracking: Tracking): HTMLElement {
  const p = h('p');
  const render = () => {
    const on = tracking.consent() === 'granted';
    p.replaceChildren(t('about.analytics'), ' ', h('b', {}, t(on ? 'about.analyticsOn' : 'about.analyticsOff')), ' ',
      h('button', { onclick: () => { tracking.setConsent(on ? 'denied' : 'granted'); render(); } }, t(on ? 'consent.deny' : 'consent.allow')));
  };
  render();
  return p;
}

/** Every skill's demo links (correct move and mistakes) in the current language, with speed and start options, and a copy-all button. */
function linkList(): Node[] {
  const base = `${location.origin}${location.pathname}`;
  const options: LinkOptions = { speed: 0.5, start: true };
  const list = h('div', { class: 'link-list' });
  const note = h('span', { class: 'muted' });
  const filter = h('input', { type: 'search', placeholder: t('help.list.filter'), oninput: () => { links = render(); } });
  const count = h('span', { class: 'muted' });
  const render = () => {
    const all = skillLinks(base, getLang(), options);
    const links = filterLinks(all, filter.value);
    setText(count, `${links.length} / ${all.length}`);
    list.replaceChildren(...[...new Set(links.map((l) => l.level))].flatMap((level) => [
      h('h3', {}, `${level} ${t(`skill.level.${level}` as Key)}`),
      h('ul', {}, ...links.filter((l) => l.level === level).map((l) => h('li', {}, `${l.label} `, h('a', { href: l.url, target: '_blank', rel: 'noopener' }, h('code', {}, l.url))))),
    ]));
    return links;
  };
  let links = render();
  const speed = h('select', { onchange: () => { options.speed = Number(speed.value); links = render(); } }, ...PLAYBACK_SPEEDS.map((v) => h('option', { value: String(v) }, `${v}×`)));
  speed.value = String(options.speed);
  const start = h('input', { type: 'checkbox', checked: true, onchange: () => { options.start = start.checked; links = render(); } });
  const copy = h('button', { onclick: () => {
    navigator.clipboard.writeText(linksText(links)).then(
      () => setText(note, t('help.list.copied')),
      (e: unknown) => setText(note, t('help.list.copyFail', { reason: String(e) })),
    );
  } }, t('help.list.copy'));
  return [
    h('p', {}, t('help.list.intro')),
    h('div', { class: 'link-opts' }, filter, count, h('label', {}, `${t('help.list.speed')} `, speed), h('label', {}, start, ` ${t('help.list.start')}`), copy, note),
    list,
  ];
}

/** Builds the help dialog; returns a function that opens it at a section. */
export function createAbout(storage: KeyValueStore | null, autoOpen = true, tracking: Tracking | null = null): (section: Section) => void {
  const dialog = byId<HTMLDialogElement>('about');
  const content = h('div', { class: 'help-body' });
  const tabs = SECTIONS.map((s) => h('button', { class: 'help-tab', onclick: () => show(s) }, t(`help.${s}.title` as Key)));
  const show = (section: Section) => {
    SECTIONS.forEach((s, i) => tabs[i]!.classList.toggle('active', s === section));
    content.replaceChildren(...body(section, tracking));
  };
  dialog.append(
    h('h2', {}, t('about.title')),
    h('nav', { class: 'help-tabs' }, ...tabs),
    content,
    h('div', { class: 'actions' }, h('button', { onclick: () => dialog.close() }, t('about.close'))),
  );
  const open = (section: Section) => {
    show(section);
    if (!dialog.open) dialog.showModal();
  };
  let seen = true;
  try {
    seen = storage?.getItem(HELP_SEEN_KEY) === '1' || storage === null; // no storage: do not open on every visit
    if (!seen && autoOpen) storage?.setItem(HELP_SEEN_KEY, '1'); // a link that starts at once does not use up the first visit
  } catch (error) {
    console.warn('Help: storage unavailable, so Quick Start is not opened automatically.', error);
  }
  if (!seen && autoOpen) open('start');
  return open;
}
