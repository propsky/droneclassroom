import { displayName } from '../input/device-model';
import { t, tOr } from '../i18n/i18n';
import type { InputController, InputSnapshot } from '../input/input-controller';
import { DEFAULT_SWITCH_MODES, MAX_DEADZONE, type ArmBinding, type ModeSwitch } from '../input/profile';
import { switchPosition } from '../input/to-control-frame';
import { FLIGHT_MODES, type FlightMode } from '../fc/level';
import { flightModeName } from './mode-difficulty';
import { SLOW_INTERVAL_MS } from '../input/rate-meter';
import { STICK_CHANNELS } from '../input/types';
import { byId, guarded, h, setText } from './dom';

const CHECKLIST = ['ctrl.check1', 'ctrl.check2', 'ctrl.check3', 'ctrl.check4'] as const;

export const armText = (a: ArmBinding | null | undefined): string =>
  !a ? t('ctrl.unbound') : a.kind === 'button' ? `button ${a.index}` : `axis ${a.index}（${a.onAbove ? '>' : '<'} ${a.threshold.toFixed(2)}）`;

function bar(value: number): HTMLElement {
  const i = h('i');
  const left = Math.min(50, 50 + value * 50);
  i.style.left = `${left}%`;
  i.style.width = `${Math.abs(value) * 50}%`;
  return h('div', { class: 'bar' }, i);
}

export function createControllerPanel(input: InputController) {
  const root = byId('controller');
  let flash: { text: string; until: number } | null = null;
  const report = (text: string) => (flash = { text, until: performance.now() + 8000 });
  const run = (fn: () => void) => guarded(report, fn)();

  const device = h('select', { onchange: () => run(() => input.selectDevice(device.value || null)) });
  const conn = h('span');
  const rate = h('span');
  const armInfo = h('span', { class: 'muted' });
  const bindInfo = h('span', { class: 'muted' }); // radio pause / reset controls
  const calibrate = h('button', { onclick: () => run(() => input.startCalibration()) }, t('ctrl.calibrate'));
  const clear = h('button', { onclick: () => run(() => input.clearCalibration()) }, t('ctrl.clear'));
  const borrow = h('button', { onclick: () => run(() => input.borrowCalibration()) }, t('ctrl.borrow'));
  const borrowNote = h('div', { class: 'muted' });
  const borrowRow = h('div', {}, borrowNote, borrow);
  const axes = h('div', { class: 'axes' });
  const buttons = h('div', { class: 'buttons' });
  const mapping = h('div', { class: 'mapping' });
  const deadzone = h('input', { type: 'number', min: 0, max: MAX_DEADZONE, step: 0.01, value: 0 });
  deadzone.addEventListener('change', () => run(() => input.setDeadzone(Number(deadzone.value))));
  const msg = h('div', { class: 'msg' });

  // CREAFLY：飛控模式三段開關（下／中／上各一種模式），像 Betaflight 的 Modes 分頁
  let profileSwitch: ModeSwitch | null = null;
  const swAxis = h('select', { onchange: () => run(() => input.setModeSwitch(swAxis.value === '' ? null : { index: Number(swAxis.value), modes: profileSwitch?.modes ?? [...DEFAULT_SWITCH_MODES] })) });
  const swModes = [0, 1, 2].map((pos) => {
    const sel = h('select', { onchange: () => {
      if (!profileSwitch) return;
      const modes = [...profileSwitch.modes] as ModeSwitch['modes'];
      modes[pos] = sel.value as FlightMode;
      run(() => input.setModeSwitch({ ...profileSwitch!, modes }));
    } }, ...FLIGHT_MODES.map((m) => h('option', { value: m }, flightModeName(m))));
    return sel;
  });
  const swRows = (['ctrl.swLow', 'ctrl.swMid', 'ctrl.swHigh'] as const).map((key, pos) => h('label', { class: 'sw-pos' }, `${t(key)} `, swModes[pos]!));
  const swNote = h('div', { class: 'muted' }, t('ctrl.swNote'));
  // CREAFLY：翻龜開關（撥桿撥到上半、或按住按鈕＝開）
  const turtleSel = h('select', { onchange: () => run(() => {
    const [kind, i] = turtleSel.value.split(':');
    const index = Number(i);
    input.setTurtle(kind === 'a' ? { kind: 'axis', index, threshold: 0, onAbove: true } : kind === 'b' ? { kind: 'button', index, onPressed: true } : null);
  }) });
  const turtleState = h('span', { class: 'muted' });
  const turtleNote = h('div', { class: 'muted' }, t('ctrl.turtleNote'));

  const selects = Object.fromEntries(STICK_CHANNELS.map((n) => [n, h('select')])) as Record<string, HTMLSelectElement>;
  const inverts = Object.fromEntries(STICK_CHANNELS.map((n) => [n, h('input', { type: 'checkbox' })])) as Record<string, HTMLInputElement>;
  for (const n of STICK_CHANNELS) {
    selects[n]!.addEventListener('change', () => run(() => input.editChannel(n, { index: Number(selects[n]!.value) })));
    inverts[n]!.addEventListener('change', () => run(() => input.editChannel(n, { inverted: inverts[n]!.checked })));
    mapping.append(h('span', {}, t(`axis.${n}`)), selects[n]!, h('label', {}, inverts[n]!, t('ctrl.invert')));
  }

  root.append(
    h('div', {}, h('h2', {}, t('ctrl.title')), device, h('div', {}, `${t('ctrl.status')} `, conn), h('div', {}, `${t('ctrl.rate')} `, rate), h('div', {}, `${t('axis.arm')} `, armInfo), h('div', {}, bindInfo), h('div', {}, calibrate, ' ', clear), borrowRow),
    h('div', { class: 'raw' }, h('h2', {}, t('ctrl.raw')), axes, buttons),
    h('div', {}, h('h2', {}, t('ctrl.mapping')), mapping, h('label', {}, `${t('ctrl.deadzone')} `, deadzone)),
    h('div', { class: 'mode-switch' }, h('h2', {}, t('ctrl.modeSwitch')), h('label', {}, `${t('ctrl.swAxis')} `, swAxis), ...swRows, swNote,
      h('h2', {}, t('ctrl.turtle')), h('label', {}, turtleSel, ' ', turtleState), turtleNote),
  );
  byId('messages').append(msg); // always visible, whatever settings tab is open

  let deviceKey = '';
  let axisCount = -1;

  return (snap: InputSnapshot, now: number): void => {
    const key = snap.devices.map((d) => d.id).join('|');
    if (key !== deviceKey) {
      deviceKey = key;
      device.replaceChildren(h('option', { value: '' }, t(snap.devices.length ? 'ctrl.choose' : 'ctrl.none')), ...snap.devices.map((d) => h('option', { value: d.id }, t('ctrl.device', { name: d.name, axes: d.axes, buttons: d.buttons }))));
    }
    if (document.activeElement !== device) device.value = snap.selected ?? '';
    setText(conn, tOr(`conn.${snap.connection}`, snap.connection));
    setText(rate, !snap.rate ? (snap.raw ? t('ctrl.measuring') : '—') : `${t('ctrl.hz', { hz: snap.rate.hz.toFixed(0), ms: snap.rate.meanIntervalMs.toFixed(1) })}${snap.rate.slow ? t('ctrl.slow', { ms: SLOW_INTERVAL_MS }) : ''}`);
    rate.classList.toggle('err', !!snap.rate?.slow);
    setText(armInfo, snap.profile && !snap.profile.arm ? t('ctrl.armKeyboard') : armText(snap.profile?.arm));
    setText(bindInfo, `${t('ctrl.pause')} ${armText(snap.profile?.pause)}　${t('ctrl.reset')} ${armText(snap.profile?.reset)}`);
    calibrate.disabled = !snap.raw || !!snap.wizard;
    clear.disabled = !snap.profile || !snap.selected;
    borrowRow.hidden = !snap.borrowFrom || !!snap.wizard;
    if (snap.borrowFrom) setText(borrowNote, t('ctrl.borrowNote', { from: displayName(snap.borrowFrom) }));

    const raw = snap.raw;
    if ((raw?.axes.length ?? 0) !== axisCount) {
      axisCount = raw?.axes.length ?? 0;
      for (const n of STICK_CHANNELS) selects[n]!.replaceChildren(...Array.from({ length: axisCount }, (_, i) => h('option', { value: i }, `axis ${i}`)));
    }
    axes.replaceChildren(...(raw?.axes ?? []).map((v, i) => h('div', { class: 'axis' }, `axis ${i}`, bar(v), v.toFixed(3))));
    buttons.replaceChildren(...(raw?.buttons ?? []).map((p, i) => h('span', { class: p ? 'on' : '' }, String(i))));

    for (const n of STICK_CHANNELS) {
      const cal = snap.profile?.channels[n];
      selects[n]!.disabled = inverts[n]!.disabled = !cal;
      if (cal && document.activeElement !== selects[n]) selects[n]!.value = String(cal.index);
      if (cal) inverts[n]!.checked = cal.inverted;
    }
    // 模式開關：只列不是搖桿的軸；目前撥在哪一段就標亮
    profileSwitch = snap.profile?.modeSwitch ?? null;
    const prof = snap.profile;
    const sticks = prof ? [...STICK_CHANNELS.map((n) => prof.channels[n].index), ...[prof.arm, prof.pause, prof.reset].flatMap((x) => (x?.kind === 'axis' ? [x.index] : []))] : []; // 搖桿和解鎖／暫停／重來用掉的軸不列
    const free = Array.from({ length: axisCount }, (_, i) => i).filter((i) => !sticks.includes(i));
    const swKey = `${free.join(',')}`;
    if (swAxis.dataset.key !== swKey) {
      swAxis.dataset.key = swKey;
      swAxis.replaceChildren(h('option', { value: '' }, t('ctrl.unbound')), ...free.map((i) => h('option', { value: i }, `axis ${i}`)));
    }
    swAxis.disabled = !snap.profile;
    if (document.activeElement !== swAxis) swAxis.value = profileSwitch ? String(profileSwitch.index) : '';
    let pos: number | null = null;
    if (profileSwitch && raw && snap.profile) {
      try { pos = switchPosition(raw, profileSwitch, snap.profile); } catch { pos = null; }
    }
    swModes.forEach((sel, i) => {
      sel.disabled = !profileSwitch;
      if (profileSwitch && document.activeElement !== sel) sel.value = profileSwitch.modes[i]!;
      swRows[i]!.classList.toggle('on', pos === i);
    });
    // 翻龜開關：搖桿、解鎖／暫停／重來、模式開關用掉的軸與按鈕不列
    const usedAxes = [...sticks, ...(prof?.modeSwitch ? [prof.modeSwitch.index] : [])];
    const usedButtons = prof ? [prof.arm, prof.pause, prof.reset].flatMap((x) => (x?.kind === 'button' ? [x.index] : [])) : [];
    const buttonCount = raw?.buttons.length ?? 0;
    const tKey = `${usedAxes.join(',')}|${usedButtons.join(',')}|${axisCount}|${buttonCount}`;
    if (turtleSel.dataset.key !== tKey) {
      turtleSel.dataset.key = tKey;
      turtleSel.replaceChildren(h('option', { value: '' }, t('ctrl.unbound')),
        ...Array.from({ length: axisCount }, (_, i) => i).filter((i) => !usedAxes.includes(i)).map((i) => h('option', { value: `a:${i}` }, t('ctrl.turtleAxis', { index: i }))),
        ...Array.from({ length: buttonCount }, (_, i) => i).filter((i) => !usedButtons.includes(i)).map((i) => h('option', { value: `b:${i}` }, `button ${i}`)));
    }
    const tb = prof?.turtle;
    turtleSel.disabled = !prof;
    if (document.activeElement !== turtleSel) turtleSel.value = tb ? `${tb.kind === 'axis' ? 'a' : 'b'}:${tb.index}` : '';
    setText(turtleState, tb ? t(snap.frame?.turtle ? 'ctrl.turtleOn' : 'ctrl.turtleOff') : '');
    deadzone.disabled = !snap.profile;
    if (snap.profile && document.activeElement !== deadzone) deadzone.value = String(snap.profile.deadzone);

    if (flash && now > flash.until) flash = null;
    const text = flash?.text ?? snap.error ?? snap.gate.message;
    if (text) {
      msg.replaceChildren(h('h2', {}, t('ctrl.message')), h('div', { class: flash || snap.error ? 'err' : '' }, text));
    } else if (snap.connection === 'Disconnected') {
      msg.replaceChildren(h('h2', {}, t(snap.everConnected ? 'ctrl.gone' : 'ctrl.notFound')), h('ul', { class: 'checklist' }, ...CHECKLIST.map((c) => h('li', {}, t(c)))));
    } else if (snap.connection === 'Connected') {
      msg.replaceChildren(h('h2', {}, t('ctrl.next')), h('div', {}, t('ctrl.needCal')));
    } else msg.replaceChildren(h('h2', {}, t('ctrl.message')), h('div', { class: 'muted' }, t(snap.gate.armed ? 'ctrl.armed' : snap.profile && !snap.profile.arm ? 'ctrl.readyKeyboard' : 'ctrl.ready')));
  };
}
