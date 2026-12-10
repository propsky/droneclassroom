import { t } from '../i18n/i18n';
import type { ControlFrame } from '../input/types';
import { hoverThrottle } from '../config/drone';
import { applyRatePreset, demoTuned, hoverAtCentre, linearThrottle, matchingRatePreset, RATE_PRESET_IDS } from '../fc/presets';
import { activeDrone, activeFc } from '../config/settings';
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

interface PlotOptions {
  from?: number;
  ticks?: number[]; // y 軸格線（同 y 的單位）
  tickLabel?: (y: number) => string;
  hLine?: { y: number; color: string; label: string }; // 虛線（例：懸停）
  marks?: { x: number; y: number; color: string }[]; // 目前搖桿位置
}

/** CREAFLY：曲線圖加格線、刻度、懸停虛線與即時搖桿點，學生看得出「推多少 → 轉多快」。 */
function plot(canvas: HTMLCanvasElement, curves: { color: string; f: (x: number) => number }[], yMax: number, o: PlotOptions = {}): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  const from = o.from ?? 0;
  const { width: w, height: hgt } = canvas;
  const px = (x: number) => ((x - from) / (1 - from)) * (w - 2) + 1;
  const py = (y: number) => hgt - 1 - (Math.min(y, yMax) / yMax) * (hgt - 2);
  ctx.clearRect(0, 0, w, hgt);
  ctx.font = '10px system-ui, sans-serif';
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  for (const y of o.ticks ?? []) {
    ctx.strokeStyle = '#232830';
    ctx.beginPath();
    ctx.moveTo(1, Math.round(py(y)) + 0.5);
    ctx.lineTo(w - 1, Math.round(py(y)) + 0.5);
    ctx.stroke();
    if (o.tickLabel) {
      ctx.fillStyle = '#6b7380';
      ctx.fillText(o.tickLabel(y), 3, py(y) - 2);
    }
  }
  for (const x of [0.25, 0.5, 0.75]) {
    ctx.strokeStyle = '#232830';
    ctx.beginPath();
    ctx.moveTo(Math.round(px(x)) + 0.5, 1);
    ctx.lineTo(Math.round(px(x)) + 0.5, hgt - 1);
    ctx.stroke();
  }
  ctx.strokeStyle = '#2b313a';
  ctx.strokeRect(0.5, 0.5, w - 1, hgt - 1);
  if (o.hLine) {
    ctx.strokeStyle = o.hLine.color;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(1, py(o.hLine.y));
    ctx.lineTo(w - 1, py(o.hLine.y));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = o.hLine.color;
    ctx.fillText(o.hLine.label, w - 4 - ctx.measureText(o.hLine.label).width, py(o.hLine.y) - 3);
  }
  ctx.lineWidth = 1.5;
  for (const c of curves) {
    ctx.strokeStyle = c.color;
    ctx.beginPath();
    for (let i = 0; i <= 80; i++) {
      const x = from + (i / 80) * (1 - from);
      if (i === 0) ctx.moveTo(px(x), py(c.f(x)));
      else ctx.lineTo(px(x), py(c.f(x)));
    }
    ctx.stroke();
  }
  for (const m of o.marks ?? []) {
    ctx.fillStyle = m.color;
    ctx.strokeStyle = '#0b0d10';
    ctx.beginPath();
    ctx.arc(px(m.x), py(m.y), 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

/** Rates (3 profiles, every Betaflight rates type in Configurator units), throttle curve and limit, airframe and wind, JSON export/import. */
export interface SettingsPanel {
  render: (s: UserSettings) => void;
  /** 目前的搖桿（示範／回放時是它們飛的那組），畫在曲線上；分頁沒打開時什麼都不做。 */
  live: (frame: Pick<ControlFrame, 'roll' | 'pitch' | 'yaw' | 'throttle'> | null) => void;
}

export function createSettingsPanel(initial: UserSettings, onChange: (s: UserSettings) => void): SettingsPanel {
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
  const rateCanvas = h('canvas', { width: 260, height: 150, title: t('set.rateTitle') });
  // CREAFLY：一鍵套用的 Rates 起點，與 Actual 三欄的白話說明
  const presetBtns = RATE_PRESET_IDS.map((id) => h('button', {
    title: t(`set.preset.${id}.tip` as const),
    onclick: () => setProfile(applyRatePreset(profile(), id, t(`set.preset.${id}` as const))),
  }, t(`set.preset.${id}` as const)));
  const ratesHelp = h('p', { class: 'muted' }, t('set.ratesHelp'));
  const demoWarn = h('p', { class: 'warn-text' }, t('set.demoTuned')); // 示範是照預設調的
  const rateLive = h('div', { class: 'muted live-readout' });

  const setThrottle = (change: Partial<ThrottleSettings>) => apply({ ...settings, throttle: { ...settings.throttle, ...change } });
  const thr = Object.fromEntries((['mid', 'hover', 'expo', 'limitPercent'] as const).map((k) => {
    const el = h('input', k === 'limitPercent' ? { type: 'number', step: 1, min: 25, max: 100 } : { type: 'number', step: 0.01, min: 0, max: 1 });
    el.addEventListener('change', () => setThrottle({ [k]: Number(el.value) }));
    return [k, el];
  })) as Record<'mid' | 'hover' | 'expo' | 'limitPercent', HTMLInputElement>;
  const curve = h('select', { onchange: () => setThrottle({ curve: curve.value as ThrottleSettings['curve'] }) },
    ...THROTTLE_CURVES.map((v) => h('option', { value: v }, t(`set.curve.${v}` as const))));
  const limitType = h('select', { onchange: () => setThrottle({ limitType: limitType.value as ThrottleSettings['limitType'] }) },
    ...THROTTLE_LIMIT_TYPES.map((v) => h('option', { value: v }, t(`set.limitType.${v}` as const))));
  const hoverLabel = h('label', {}, `${t('set.hover')} `, thr.hover);
  const thrCanvas = h('canvas', { width: 150, height: 150, title: t('set.thrTitle') });
  // CREAFLY：「搖桿中間＝懸停」照目前機體算 Throttle Hover；「線性」恢復預設
  const hoverBtn = h('button', { title: t('set.hoverCentreTip'), onclick: () => setThrottle(hoverAtCentre(settings.throttle, activeDrone(settings))) }, t('set.hoverCentre'));
  const linearBtn = h('button', { onclick: () => setThrottle(linearThrottle(settings.throttle)) }, t('set.thrLinear'));
  const thrHelp = h('p', { class: 'muted' }, t('set.thrHelp'));
  const thrLive = h('div', { class: 'muted live-readout' });
  let lastLive: Pick<ControlFrame, 'roll' | 'pitch' | 'yaw' | 'throttle'> | null = null;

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
    h('div', {}, h('h2', {}, t('set.rateProfile')), slot, name, h('label', {}, `${t('set.type')} `, type), quickLabel,
      h('p', { class: 'muted' }, t('set.ratesSource'))),
    h('div', {}, h('h2', {}, t('set.presets')), h('div', { class: 'preset-row' }, ...presetBtns), demoWarn, ratesHelp),
    h('div', {}, h('table', {},
      h('tr', {}, h('th'), ...heads, h('th', {}, t('set.fullStick'))),
      ...RATE_AXES.map((axis) => h('tr', {}, h('th', { style: `color:${AXIS_COLOR[axis]}` }, t(`axis.${axis}` as const)), ...FIELDS.map((k) => h('td', {}, cells[axis][k])), full[axis])))),
    h('div', {}, h('h2', {}, t('set.rateCurve')), rateCanvas, rateLive),
    h('div', {}, h('h2', {}, t('set.throttle')), h('div', { class: 'preset-row' }, hoverBtn, linearBtn), h('label', {}, `${t('set.curve')} `, curve),
      h('label', {}, 'MID ', thr.mid), hoverLabel, h('label', {}, 'EXPO ', thr.expo),
      h('label', {}, `${t('set.limit')} `, limitType, thr.limitPercent, '%'), thrHelp),
    h('div', {}, h('h2', {}, t('set.thrCurve')), thrCanvas, thrLive),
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
    const preset = matchingRatePreset(p);
    RATE_PRESET_IDS.forEach((id, i) => presetBtns[i]!.classList.toggle('on', id === preset));
    ratesHelp.hidden = p.type !== 'actual';
    demoWarn.hidden = demoTuned(activeFc(s));
    const centred = hoverAtCentre(s.throttle, activeDrone(s));
    hoverBtn.classList.toggle('on', (['curve', 'mid', 'hover', 'expo'] as const).every((k) => s.throttle[k] === centred[k]));
    draw();
  };

  /** 兩張曲線圖；有即時搖桿時畫上目前的點和讀數。 */
  const draw = () => {
    const p = profile();
    const top = Math.max(...RATE_AXES.map((axis) => maxRate(p, axis)));
    const yMax = Math.min(2000, Math.max(500, Math.ceil((top * 1.1) / 250) * 250)); // 依最大轉速縮放，小 rates 也看得清楚
    const step = yMax > 1000 ? 500 : 250;
    const f = lastLive;
    plot(rateCanvas, RATE_AXES.map((axis) => ({ color: AXIS_COLOR[axis], f: (x: number) => axisRate(x, p, axis) })), yMax, {
      ticks: Array.from({ length: Math.floor(yMax / step) }, (_, i) => (i + 1) * step),
      tickLabel: (y) => `${y}°/s`,
      marks: f ? RATE_AXES.map((axis) => ({ x: Math.abs(f[axis]), y: Math.abs(axisRate(f[axis], p, axis)), color: AXIS_COLOR[axis] })) : [],
    });
    const thr = settings.throttle;
    const hover = hoverThrottle(activeDrone(settings));
    plot(thrCanvas, [{ color: '#66bb6a', f: (x: number) => throttleCurve(x, thr) }], 1, {
      ticks: [0.25, 0.5, 0.75],
      hLine: { y: hover, color: '#ffb74d', label: t('set.hoverLine', { pct: Math.round(hover * 100) }) },
      marks: f ? [{ x: f.throttle, y: throttleCurve(f.throttle, thr), color: '#66bb6a' }] : [],
    });
    rateLive.replaceChildren(...(f ? RATE_AXES.map((axis) => h('div', { style: `color:${AXIS_COLOR[axis]}` },
      t('set.liveRate', { axis: t(`axis.${axis}` as const), stick: Math.round(Math.abs(f[axis]) * 100), dps: Math.round(Math.abs(axisRate(f[axis], p, axis))) }))) : []));
    setText(thrLive, f ? t('set.liveThr', { stick: Math.round(f.throttle * 100), out: Math.round(throttleCurve(f.throttle, thr) * 100) }) : '');
  };

  render(initial);
  return {
    render,
    live: (frame) => {
      if (root.hidden || root.offsetParent === null) return;
      if (!frame) {
        if (lastLive) {
          lastLive = null;
          draw();
        }
        return;
      }
      const near = (a: number, b: number) => Math.abs(a - b) < 0.005;
      if (lastLive && near(lastLive.roll, frame.roll) && near(lastLive.pitch, frame.pitch) && near(lastLive.yaw, frame.yaw) && near(lastLive.throttle, frame.throttle)) return;
      lastLive = { roll: frame.roll, pitch: frame.pitch, yaw: frame.yaw, throttle: frame.throttle };
      draw();
    },
  };
}
