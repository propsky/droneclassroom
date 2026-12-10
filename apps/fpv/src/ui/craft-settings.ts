import { activeDrone, PHYSICS_IDS, WIND_SPEEDS, type PhysicsId, type UserSettings } from '../config/settings';
import { setupOf, type DroneSetup } from '../config/drone-setup';
import { t } from '../i18n/i18n';
import { WIND_FROM, type WindFrom } from '../physics/wind';
import { BATTERY_CAPACITIES, BATTERY_CELLS } from '../physics/battery';
import { h, setText } from './dom';

const FIELDS: { key: keyof DroneSetup; digits: number; step: number }[] = [
  { key: 'massG', digits: 0, step: 1 }, { key: 'thrustToWeight', digits: 1, step: 0.1 },
  { key: 'hoverPercent', digits: 1, step: 0.5 }, { key: 'topSpeedKmh', digits: 0, step: 1 },
];

/**
 * The airframe (weight, thrust-to-weight, hover throttle, top speed → the physics) and the wind on the
 * open field. `apply` validates and saves, or reports why not.
 */
export function createCraftSettings(apply: (next: UserSettings) => void): { nodes: HTMLElement[]; render: (s: UserSettings) => void } {
  let settings: UserSettings;
  const inputs = Object.fromEntries(FIELDS.map((f) => [f.key, h('input', { type: 'number', step: f.step, size: 6 })])) as Record<keyof DroneSetup, HTMLInputElement>;
  const setup = (): DroneSetup => Object.fromEntries(FIELDS.map((f) => [f.key, Number(inputs[f.key].value)])) as unknown as DroneSetup;
  for (const f of FIELDS) inputs[f.key].addEventListener('change', () => apply({ ...settings, drone: setup() }));
  const derived = h('p', { class: 'muted' });
  const reset = h('button', { onclick: () => apply({ ...settings, drone: null }) }, t('set.droneReset'));

  const speed = h('select', { onchange: () => apply({ ...settings, wind: { ...settings.wind, speed: Number(speed.value) } }) },
    ...WIND_SPEEDS.map((v) => h('option', { value: String(v) }, v === 0 ? t('set.windNone') : v === 1 ? t('set.windLight') : `${v} m/s`)));
  const from = h('select', { onchange: () => apply({ ...settings, wind: { ...settings.wind, from: from.value as WindFrom } }) },
    ...WIND_FROM.map((d) => h('option', { value: d }, t(`set.windFrom.${d}`))));
  const gust = h('input', { type: 'checkbox', onchange: () => apply({ ...settings, wind: { ...settings.wind, gust: gust.checked } }) });

  // CREAFLY：擬真電池
  const batOn = h('input', { type: 'checkbox', onchange: () => apply({ ...settings, battery: { ...settings.battery, enabled: batOn.checked } }) });
  const cells = h('select', { onchange: () => apply({ ...settings, battery: { ...settings.battery, cells: Number(cells.value) } }) },
    ...BATTERY_CELLS.map((n) => h('option', { value: String(n) }, `${n}S`)));
  const capacity = h('select', { onchange: () => apply({ ...settings, battery: { ...settings.battery, capacityMah: Number(capacity.value) } }) },
    ...BATTERY_CAPACITIES.map((n) => h('option', { value: String(n) }, `${n} mAh`)));

  // CREAFLY：飛行物理
  const physics = h('select', { onchange: () => apply({ ...settings, physics: physics.value as PhysicsId }) },
    ...PHYSICS_IDS.map((id) => h('option', { value: id }, t(`set.physics.${id}`))));

  const nodes = [
    h('div', {}, h('h2', {}, t('set.drone')), ...FIELDS.map((f) => h('label', {}, `${t(`drone.${f.key}`)} `, inputs[f.key])), reset, derived,
      h('p', { class: 'muted' }, t('set.droneNote'))),
    h('div', {}, h('h2', {}, t('set.wind')), h('label', {}, `${t('set.windSpeed')} `, speed), h('label', {}, `${t('set.windFromLabel')} `, from),
      h('label', {}, gust, ` ${t('set.windGust')}`), h('p', { class: 'muted' }, t('set.windNote'))),
    h('div', {}, h('h2', {}, t('set.battery')), h('label', {}, batOn, ` ${t('set.batteryOn')}`), h('label', {}, `${t('set.batteryCells')} `, cells),
      h('label', {}, `${t('set.batteryCapacity')} `, capacity), h('p', { class: 'muted' }, t('set.batteryNote'))),
    h('div', {}, h('h2', {}, t('set.physics')), h('label', {}, physics), h('p', { class: 'muted' }, t('set.physicsNote'))),
  ];
  const render = (s: UserSettings) => {
    settings = s;
    const d = activeDrone(s);
    const values = setupOf(d);
    for (const f of FIELDS) inputs[f.key].value = values[f.key].toFixed(f.digits);
    setText(derived, t('set.droneDerived', { n: d.thrustExponent.toFixed(2), k: d.dragCoeff.toFixed(4), name: s.drone ? t('set.droneCustom') : t('set.droneDefault') }));
    reset.disabled = s.drone === null;
    speed.value = String(s.wind.speed);
    from.value = s.wind.from;
    gust.checked = s.wind.gust;
    batOn.checked = s.battery.enabled;
    cells.value = String(s.battery.cells);
    capacity.value = String(s.battery.capacityMah);
    cells.disabled = capacity.disabled = !s.battery.enabled;
    physics.value = s.physics;
  };
  return { nodes, render };
}
