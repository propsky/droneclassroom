import { tOr } from '../i18n/i18n';
import { FLIGHT_MODES, type FlightMode } from '../fc/level';
import { modeOption } from './mode-difficulty';
import { byId, h, isTyping, setText } from './dom';

/** Frames-per-second readout in the title bar (spec: 60 fps target). Call once per frame. */
export function createFpsCounter(): (now: number) => void {
  const el = byId('fps');
  let frames = 0;
  let since = performance.now();
  return (now) => {
    frames++;
    if (now - since < 1000) return;
    setText(el, `${Math.round((frames * 1000) / (now - since))} fps`);
    frames = 0;
    since = now;
  };
}

/**
 * Flight-mode picker (DJI P / DJI S / DJI A / Angle / Horizon / Acro, easiest first, each with its difficulty stars) in the title bar; M cycles. Starts in `initial`;
 * `onChange` stores the pilot's own choices. `.set()` switches without storing (e.g. Acro for a flip).
 */
export function createFlightModeControl(initial: FlightMode, onChange: (m: FlightMode) => void): { (): FlightMode; set(m: FlightMode): void } {
  const select = byId<HTMLSelectElement>('flight-mode');
  select.append(...FLIGHT_MODES.map((m) => h('option', { value: m }, modeOption(m))));
  let mode = initial;
  select.value = mode;
  select.addEventListener('change', () => onChange((mode = select.value as FlightMode)));
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyM' || isTyping(e) || e.repeat) return;
    mode = FLIGHT_MODES[(FLIGHT_MODES.indexOf(mode) + 1) % FLIGHT_MODES.length]!;
    select.value = mode;
    onChange(mode);
  });
  return Object.assign(() => mode, { set: (m: FlightMode) => void (select.value = mode = m) });
}

/** Bottom panel tabs (遙控器／控制設定／紀錄): each button shows the element named in data-tab. */
export function wireTabs(): void {
  const buttons = [...byId('tabs').querySelectorAll('button')];
  for (const tab of buttons) {
    tab.addEventListener('click', () => {
      for (const other of buttons) {
        other.classList.toggle('on', other === tab);
        byId(other.dataset.tab!).hidden = other !== tab;
      }
    });
  }
}

/** Connection pill (state name doubles as its CSS class) and the selected device name. */
export function createConnectionView(): (connection: string, device: string | null) => void {
  const pill = byId('conn-pill');
  const name = byId('conn-device');
  return (connection, device) => {
    setText(pill, tOr(`conn.${connection}`, connection)); // CREAFLY：繁中狀態名（CSS class 仍用英文狀態）
    pill.className = `pill ${connection}`;
    setText(name, device ?? '');
  };
}
