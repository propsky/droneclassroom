import { FEATURES } from '../config/features';
import { t } from '../i18n/i18n';
import type { KeyValueStore } from '../input/profile-store';
import { TRAIL_COLOR_BY, type TrailColorBy } from '../render/trail-color';
import { byId, h } from './dom';

export interface TrailOptions {
  showTrail: boolean;
  trailStyle: 'line' | 'motors';
  headingTicks: boolean;
  colorBy: TrailColorBy;
  thrustTicks: boolean;
  strobe: boolean;
  strobeLite: boolean;
}

const KEY = 'fpv-trainer.trail';
// CREAFLY：預設只畫一條細線（原版：四條馬達軌跡＋機頭箭頭＋頻閃機身，學生看成一堆殘影）；選單裡都還能打開
const DEFAULTS: TrailOptions = { showTrail: true, trailStyle: 'line', headingTicks: false, colorBy: 'phase', thrustTicks: false, strobe: false, strobeLite: false };
const HINT: Record<TrailColorBy, 'trail.rampHint' | 'trail.thrustHint' | null> = { phase: null, speed: 'trail.rampHint', throttle: 'trail.rampHint', thrust: 'trail.thrustHint' };

/** "Trail ▾" menu in the external toolbar. Features switched off in config/features.ts show no control. */
export function createTrailMenu(storage: KeyValueStore | null, onClear: () => void): () => TrailOptions {
  let o: TrailOptions = { ...DEFAULTS };
  try {
    o = { ...DEFAULTS, ...(JSON.parse(storage?.getItem(KEY) ?? '{}') as Partial<TrailOptions>) };
  } catch (e) {
    console.warn('Saved trail options unreadable; using defaults.', e);
  }
  if (o.trailStyle !== 'line') o.trailStyle = 'motors'; // older saved styles (the ribbons) map to the motor trails
  const save = () => storage?.setItem(KEY, JSON.stringify(o));
  const menu = byId<HTMLDetailsElement>('trail-menu');
  const check = (key: 'showTrail' | 'headingTicks' | 'thrustTicks' | 'strobe' | 'strobeLite', label: string) => {
    const box = h('input', { type: 'checkbox' });
    box.checked = o[key];
    box.addEventListener('change', () => ((o[key] = box.checked), save()));
    return h('label', {}, box, ` ${label}`);
  };
  const select = <K extends 'trailStyle' | 'colorBy'>(key: K, values: readonly TrailOptions[K][], label: (v: TrailOptions[K]) => string) => {
    const el = h('select', {}, ...values.map((v) => h('option', { value: v }, label(v))));
    el.value = o[key];
    el.addEventListener('change', () => ((o[key] = el.value as TrailOptions[K]), save(), sync()));
    return el;
  };
  const hint = h('p', { class: 'muted' });
  const items: HTMLElement[] = [check('showTrail', t('trail.show')), h('button', { onclick: onClear, title: t('ext.clearTitle') }, t('ext.clear'))];
  if (FEATURES.motorTrails) items.push(h('label', {}, `${t('trail.style')} `, select('trailStyle', ['line', 'motors'] as const, (v) => t(`trail.${v}` as const))));
  if (FEATURES.headingTicks) items.push(check('headingTicks', t('trail.heading')));
  const colorSel = select('colorBy', TRAIL_COLOR_BY, (v) => t(`trail.color.${v}` as const));
  if (FEATURES.trailColorBy) items.push(h('label', {}, `${t('trail.colorBy')} `, colorSel));
  if (FEATURES.thrustTicks) items.push(check('thrustTicks', t('trail.ticks')));
  if (FEATURES.strobeGhosts) items.push(check('strobe', t('trail.strobe')), check('strobeLite', t('trail.strobeLite')));
  const sync = () => {
    const motors = FEATURES.motorTrails && o.trailStyle === 'motors';
    const lines = [motors ? t('trail.motorsHint') : '', HINT[o.colorBy] ? t(HINT[o.colorBy]!) : ''].filter(Boolean);
    hint.textContent = lines.join('\n');
    const key = lines.length ? 'x' : null;
    hint.hidden = !key;
  };
  menu.append(h('summary', {}, `${t('ext.trail')} ▾`), h('div', { class: 'menu-body' }, ...items, hint));
  document.addEventListener('pointerdown', (e) => menu.open && !menu.contains(e.target as Node) && (menu.open = false));
  sync();
  // A switched-off feature is forced to its "off" value, whatever was saved.
  return () => ({
    showTrail: o.showTrail,
    trailStyle: FEATURES.motorTrails ? o.trailStyle : 'line',
    headingTicks: FEATURES.headingTicks && o.headingTicks,
    colorBy: FEATURES.trailColorBy ? o.colorBy : 'phase',
    thrustTicks: FEATURES.thrustTicks && o.thrustTicks,
    strobe: FEATURES.strobeGhosts && o.strobe,
    strobeLite: o.strobeLite,
  });
}
