import { FLIGHT_MODE_LABEL, type FlightMode } from '../fc/level';
import { t, tOr, type Key } from '../i18n/i18n';
import { h } from './dom';

/**
 * How hard each flight mode is to fly steadily (not to do tricks in), 1–5 stars; 3D (reversible motors) is
 * the top of the scale but is not simulated. Rows of the help table, easiest first.
 */
const LADDER = [['dji-p', 1], ['dji-s', 1.5], ['dji-a', 2], ['angle', 3], ['horizon', 3.5], ['acro', 4], ['3d', 5]] as const;
type Rung = (typeof LADDER)[number][0];

export const MODE_STARS = Object.fromEntries(LADDER) as Record<Rung, number>;

/** "★★★½" for 3.5. */
export const stars = (n: number): string => '★'.repeat(Math.floor(n)) + (n % 1 ? '½' : '');

/** CREAFLY：飛控模式的顯示名稱（繁中：自穩、半自穩、手動…；其他語言照原作）。 */
export const flightModeName = (m: FlightMode): string => tOr(`fc.mode.${m}`, FLIGHT_MODE_LABEL[m]);

/** Menu text: name and stars, e.g. "Acro ★★★★". */
export const modeOption = (m: FlightMode): string => `${flightModeName(m)} ${stars(MODE_STARS[m])}`;

/** Help section: every mode with its stars and what makes it harder than the one before. */
export function modesHelp(): Node[] {
  const head = h('tr', {}, ...(['mode', 'stars', 'why'] as const).map((c) => h('th', {}, t(`help.modes.col.${c}` as Key))));
  const rows = LADDER.map(([id, n]) => h('tr', {},
    h('td', {}, id === '3d' ? '3D' : flightModeName(id)),
    h('td', { class: 'stars' }, `${stars(n)} (${n})`),
    h('td', {}, t(`help.modes.why.${id}` as Key))));
  return [h('p', {}, t('help.modes.intro')), h('table', { class: 'modes' }, h('thead', {}, head), h('tbody', {}, ...rows)), h('p', {}, t('help.modes.note'))];
}
