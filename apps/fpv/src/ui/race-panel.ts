import { t } from '../i18n/i18n';
import { bestLap, lapText, type RaceView } from '../race/race';
import type { KeyValueStore } from '../input/profile-store';
import { byId, h, setText } from './dom';

const KEY = 'creafly-v2.race'; // 開著賽道嗎（'1'）
const BEST_KEY = 'creafly-v2.race-best'; // 這台電腦的最佳圈（ms）
const FLASH_MS = 2500; // 完成一圈／作廢的提示留多久

export interface RacePanelState {
  available: boolean; // 自由飛行（招式有自己的路線，不顯示）
  onGrass: boolean;
  view: RaceView | null; // 沒開或不在草地＝null
  now: number; // 模擬時間
}

/** 上次有沒有開著賽道（Session 建立時要用，面板之後才建）。 */
export const raceWanted = (storage: KeyValueStore | null): boolean => storage?.getItem(KEY) === '1';

/**
 * CREAFLY：穿門賽道的面板（自由飛行的階段指示下面）與 OSD 上的圈速。開關記在這台電腦；
 * 最佳圈也記在這台電腦（不上傳）。
 */
export function createRacePanel(storage: KeyValueStore | null, onToggle: (on: boolean) => void): { wanted: boolean; update: (s: RacePanelState) => void } {
  let wanted = raceWanted(storage);
  let best = Number(storage?.getItem(BEST_KEY) ?? NaN);
  if (!(best > 0)) best = NaN;
  const box = h('input', { type: 'checkbox' });
  box.checked = wanted;
  box.addEventListener('change', () => {
    wanted = box.checked;
    storage?.setItem(KEY, wanted ? '1' : '0');
    onToggle(wanted);
  });
  const status = h('div', { class: 'race-status' });
  const current = h('div', { class: 'race-current' });
  const list = h('ol', { class: 'race-laps' });
  const bestEl = h('div', { class: 'muted' });
  const note = h('p', { class: 'muted' }, t('race.note'));
  const root = h('div', { class: 'race-box' }, h('label', {}, box, ` ${t('race.toggle')}`), status, current, list, bestEl, note);
  byId('phase-panel').append(root);
  const osd = byId('osd-lap');
  let shownLaps: readonly number[] | null = null;

  const update = (s: RacePanelState) => {
    root.hidden = !s.available;
    const v = s.view;
    osd.hidden = !v;
    for (const el of [current, list, bestEl]) el.hidden = !v;
    if (!s.available) return;
    if (!v) {
      setText(status, wanted && !s.onGrass ? t('race.grassOnly') : '');
      return;
    }
    const sessionBest = bestLap(v.laps);
    if (sessionBest !== null && !(sessionBest >= best)) {
      best = sessionBest;
      storage?.setItem(BEST_KEY, String(Math.round(best)));
    }
    const running = v.lapStart === null ? null : s.now - v.lapStart;
    const flash = v.event && s.now - v.event.t < FLASH_MS ? v.event : null;
    setText(status, v.lapStart === null ? t('race.waiting') : t('race.next', { n: v.next + 1, total: v.gates }));
    setText(current, flash?.kind === 'void' ? t('race.void') : running === null ? '' : `${t('race.lap', { n: v.laps.length + 1 })}  ${lapText(running)} s`);
    current.classList.toggle('warn-text', flash?.kind === 'void');
    if (v.laps !== shownLaps) {
      shownLaps = v.laps;
      list.replaceChildren(...v.laps.map((ms, i) => h('li', { class: ms === sessionBest ? 'best' : '' }, `${t('race.lap', { n: i + 1 })}  ${lapText(ms)} s`)));
    }
    setText(bestEl, Number.isNaN(best) ? '' : `${t('race.bestHere')} ${lapText(best)} s`);
    // OSD：圈數、這圈的時間（剛跑完一圈時顯示那圈的成績）、下一道門
    const lapLine = flash?.kind === 'lap' ? `${t('race.lapDone')} ${lapText(v.laps.at(-1)!)}` : running === null ? t('osd.gateStart') : `${t('osd.lap')}${v.laps.length + 1} ${lapText(running)}`;
    setText(osd, `${lapLine}  ${t('osd.gate')} ${v.next + 1}/${v.gates}`);
    osd.classList.toggle('flash', flash?.kind === 'lap');
  };
  return { wanted, update };
}
