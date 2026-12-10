import { t } from '../i18n/i18n';
import { DEFAULT_SETTINGS, exportSettings, importSettings, PROFILE_SLOTS, validateSettings, type UserSettings } from '../config/settings';
import { axisRate, maxRate, RATE_AXES, RATE_LABELS, RATE_LIMITS, RATES_TYPES, type AxisRates, type RateAxis, type RateProfile, type RatesType } from '../fc/rates';
import { THROTTLE_CURVES, THROTTLE_LIMIT_TYPES, throttleCurve, type ThrottleSettings } from '../fc/throttle';
import { byId, guarded, h, setText } from './dom';
import { createCraftSettings } from './craft-settings';

const AXIS_COLOR = { roll: '#4fc3f7', pitch: '#ef5350', yaw: '#ffd54f' } as const;
const FIELDS = ['rcRate', 'rate', 'expo'] as const;
const TYPE_NAME: Record<RatesType, string> = { actual: 'Actual', betaflight: 'Betaflight', quick: 'Quick', kiss: 'KISS', raceflight: 'Raceflight', linear: 'Linear' };
/** Starting values per type, each about 670 °/s at full stick like the Betaflight default. */
const TYPE_START: Record<RatesType, AxisRates> = {
  actual: { rcRate: 70, rate: 670, expo: 0 }, betaflight: { rcRate: 1, rate: 0.7, expo: 0 }, quick: { rcRate: 1, rate: 670, expo: 0 },
  kiss: { rcRate: 1, rate: 0.7, expo: 0 }, raceflight: { rcRate: 370, rate: 80, expo: 0 }, linear: { rcRate: 0, rate: 670, expo: 0 },
};

function plot(canvas: HTMLCanvasElement, curves: { color: string; f: (x: number) => number }[], yMax: number, from = 0): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  const { width: w, height: hgt } = canvas;
  ctx.clearRect(0, 0, w, hgt);
  ctx.strokeStyle = '#2b313a';
  ctx.strokeRect(0.5, 0.5, w - 1, hgt - 1);
  for (const c of curves) {
    ctx.strokeStyle = c.color;
    ctx.beginPath();
    for (let i = 0; i <= 50; i++) {
      const x = from + (i / 50) * (1 - from);
      const px = ((x - from) / (1 - from)) * (w - 2) + 1;
      const py = hgt - 1 - (c.f(x) / yMax) * (hgt - 2);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
}

/** Rates (3 profiles, every Betaflight rates type in Configurator units), throttle curve and limit, airframe and wind, JSON export/import. */
export function createSettingsPanel(initial: UserSettings, onChange: (s: UserSettings) => void): (s: UserSettings) => void {
  const root = byId('settings-panel');
  let settings = initial;
  const msg = h('div', { class: 'msg' });
  const report = (text: string) => {
    msg.className = 'msg err';
    setText(msg, text);
  };
  const apply = (next: UserSettings) => guarded(report, () => {
    const checked = validateSettings(next);
    if (typeof checked === 'string') throw new Error(checked);
    msg.className = 'msg muted';
    setText(msg, t('set.applied'));
    onChange(checked);
  })();
  const profile = (): RateProfile => settings.rateProfiles[settings.activeProfile]!;
  const setProfile = (p: RateProfile) => apply({ ...settings, rateProfiles: settings.rateProfiles.map((x, i) => (i === settings.activeProfile ? p : x)) });

  const slot = h('select', { onchange: () => apply({ ...settings, activeProfile: Number(slot.value) }) });
  const name = h('input', { type: 'text', maxlength: 40, size: 14 });
  name.addEventListener('change', () => setProfile({ ...profile(), name: name.value }));
  // A new type starts from values giving about the same 670 °/s at full stick (numbers mean different things per type).
  const type = h('select', { onchange: () => {
    const v = type.value as RatesType;
    setProfile({ ...profile(), type: v, roll: { ...TYPE_START[v] }, pitch: { ...TYPE_START[v] }, yaw: { ...TYPE_START[v] } });
  } }, ...RATES_TYPES.map((v) => h('option', { value: v }, v === 'linear' ? t('set.linear') : TYPE_NAME[v])));
  const quickExpo = h('input', { type: 'checkbox', onchange: () => setProfile({ ...profile(), quickRcExpo: quickExpo.checked }) });
  const quickLabel = h('label', {}, quickExpo, ` ${t('set.quickRcExpo')}`);
  const cells = Object.fromEntries(RATE_AXES.map((axis) => [axis, Object.fromEntries(FIELDS.map((k) => {
    const el = h('input', { type: 'number', min: 0 });
    el.addEventListener('change', () => setProfile({ ...profile(), [axis]: { ...profile()[axis], [k]: Number(el.value) } }));
    return [k, el];
  })) as Record<keyof AxisRates, HTMLInputElement>])) as Record<RateAxis, Record<keyof AxisRates, HTMLInputElement>>;
  const full = Object.fromEntries(RATE_AXES.map((a) => [a, h('td', { class: 'num' }) as HTMLElement])) as Record<RateAxis, HTMLElement>;
  const heads = FIELDS.map(() => h('th'));
  const rateCanvas = h('canvas', { width: 150, height: 96, title: t('set.rateTitle') });

  const setThrottle = (change: Partial<ThrottleSettings>) => apply({ ...settings, throttle: { ...settings.throttle, ...change } });
  const thr = Object.fromEntries((['mid', 'hover', 'expo', 'limitPercent'] as const).map((k) => {
    const el = h('input', k === 'limitPercent' ? { type: 'number', step: 1, min: 25, max: 100 } : { type: 'number', step: 0.01, min: 0, max: 1 });
    el.addEventListener('change', () => setThrottle({ [k]: Number(el.value) }));
    return [k, el];
  })) as Record<'mid' | 'hover' | 'expo' | 'limitPercent', HTMLInputElement>;
  const curve = h('select', { onchange: () => setThrottle({ curve: curve.value as ThrottleSettings['curve'] }) },
    ...THROTTLE_CURVES.map((v) => h('option', { value: v }, t(`set.curve.${v}` as const))));
  const limitType = h('select', { onchange: () => setThrottle({ limitType: limitType.value as ThrottleSettings['limitType'] }) },
    ...THROTTLE_LIMIT_TYPES.map((v) => h('option', { value: v }, v[0]!.toUpperCase() + v.slice(1))));
  const hoverLabel = h('label', {}, 'Hover ', thr.hover);
  const thrCanvas = h('canvas', { width: 96, height: 96, title: t('set.thrTitle') });

  const file = h('input', { type: 'file', accept: 'application/json,.json' });
  file.hidden = true;
  file.addEventListener('change', () => {
    const chosen = file.files?.[0];
    if (!chosen) return;
    chosen.text().then((text) => apply(importSettings(text)), (e: unknown) => report(t('set.readFail', { reason: String(e) })))
      .catch((e: unknown) => report(e instanceof Error ? e.message : String(e)));
    file.value = '';
  });
  const exportBtn = h('button', { onclick: () => {
    const url = URL.createObjectURL(new Blob([exportSettings(settings)], { type: 'application/json' }));
    const a = h('a', { href: url, download: 'fpv-trainer-settings.json' });
    a.click();
    URL.revokeObjectURL(url);
  } }, t('set.export'));
  const importBtn = h('button', { onclick: () => file.click() }, t('set.import'));
  const resetBtn = h('button', { onclick: () => apply(DEFAULT_SETTINGS) }, t('set.reset'));
  const craft = createCraftSettings(apply);

  root.append(
    h('div', {}, h('h2', {}, 'Rate profile'), slot, name, h('label', {}, `${t('set.type')} `, type), quickLabel,
      h('p', { class: 'muted' }, t('set.ratesSource'))),
    h('div', {}, h('table', {},
      h('tr', {}, h('th'), ...heads, h('th', {}, t('set.fullStick'))),
      ...RATE_AXES.map((axis) => h('tr', {}, h('th', { style: `color:${AXIS_COLOR[axis]}` }, axis), ...FIELDS.map((k) => h('td', {}, cells[axis][k])), full[axis])))),
    h('div', {}, h('h2', {}, t('set.rateCurve')), rateCanvas),
    h('div', {}, h('h2', {}, 'Throttle'), h('label', {}, `${t('set.curve')} `, curve),
      h('label', {}, 'MID ', thr.mid), hoverLabel, h('label', {}, 'EXPO ', thr.expo),
      h('label', {}, `${t('set.limit')} `, limitType, thr.limitPercent, '%')),
    h('div', {}, h('h2', {}, t('set.thrCurve')), thrCanvas),
    ...craft.nodes,
    h('div', {}, h('h2', {}, t('set.save')), exportBtn, importBtn, resetBtn, file, msg),
  );

  const render = (s: UserSettings) => {
    settings = s;
    craft.render(s);
    const p = profile();
    slot.replaceChildren(...Array.from({ length: PROFILE_SLOTS }, (_, i) => h('option', { value: i }, `${i + 1}. ${s.rateProfiles[i]!.name}`)));
    slot.value = String(s.activeProfile);
    name.value = p.name;
    type.value = p.type;
    quickExpo.checked = p.quickRcExpo;
    quickLabel.hidden = p.type !== 'quick';
    FIELDS.forEach((k, i) => setText(heads[i]!, RATE_LABELS[p.type][k]));
    for (const axis of RATE_AXES) {
      for (const k of FIELDS) {
        const [lo, hi] = RATE_LIMITS[p.type][k];
        Object.assign(cells[axis][k], { value: String(p[axis][k]), min: lo, max: hi, step: hi <= 2.55 ? 0.01 : 1, disabled: p.type === 'linear' && k !== 'rate' });
      }
      setText(full[axis], maxRate(p, axis).toFixed(0));
    }
    curve.value = s.throttle.curve;
    limitType.value = s.throttle.limitType;
    for (const k of ['mid', 'hover', 'expo', 'limitPercent'] as const) thr[k].value = String(s.throttle[k]);
    hoverLabel.hidden = s.throttle.curve === 'legacy'; // 4.5 has no hover setting
    thr.limitPercent.disabled = s.throttle.limitType === 'off';
    plot(rateCanvas, RATE_AXES.map((axis) => ({ color: AXIS_COLOR[axis], f: (x: number) => axisRate(x, p, axis) })), 2000);
    plot(thrCanvas, [{ color: '#66bb6a', f: (x: number) => throttleCurve(x, s.throttle) }], 1);
  };
  render(initial);
  return render;
}
