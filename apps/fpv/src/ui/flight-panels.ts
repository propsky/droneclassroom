import { t } from '../i18n/i18n';
import { collisionRadiusM, DEFAULT_DRONE, GRAVITY, type DroneSpec } from '../config/drone';
import { ceilingAt, type Arena } from '../physics/arena';
import { pilotRates } from '../fc/rates';
import { rotate, tiltDeg } from '../math/quat';
import { DEG, length, scale, vec3 } from '../math/vec3';
import type { GoggleSettings } from '../render/scene-view';
import type { FlightSample } from '../sim/sample';
import { createGoggleOsd } from './goggle-osd';
import { flightModeName } from './mode-difficulty';
import { isUpright } from '../physics/wreck';
import { LAND_SOC, LOW_CELL_V } from '../physics/battery';
import { byId, h, setText } from './dom';

const fmt = (v: number, digits = 0) => (Object.is(Math.round(v), -0) ? 0 : v).toFixed(digits);

/** Derived numbers every panel shows; computed once per frame from one FlightSample. */
export function readings(s: FlightSample, drone: DroneSpec = DEFAULT_DRONE) {
  const { state, thrust } = s;
  const thrustWorld = rotate(state.q, vec3(0, thrust, 0));
  return {
    altitude: state.pos.y,
    speed: length(state.vel),
    climb: state.vel.y,
    tilt: tiltDeg(state.q),
    targetRates: pilotRates(scale(s.rateTarget, DEG)),
    actualRates: pilotRates(state.omega),
    thrust,
    thrustVertical: thrustWorld.y,
    weight: drone.massKg * GRAVITY,
  };
}

export type Readings = ReturnType<typeof readings>;

export function createFlightPanels() {
  const readout = byId('ext-readout');
  const overlay = byId('crash-overlay');
  const reason = byId('crash-reason');
  const crashHint = byId('crash-hint');
  const osd = {
    throttle: byId('osd-throttle'), bat: byId('osd-bat'), alt: byId('osd-alt'), arm: byId('osd-arm'), rot: byId('osd-rot'), time: byId('osd-time'),
  };
  const rows = [t('causal.sticks'), t('causal.target'), t('causal.actual')];
  const cells = rows.map(() => [h('td'), h('td'), h('td')] as const);
  const tilt = h('td', { colspan: 3 });
  const vertical = h('td', { colspan: 3 });
  byId('causal').append(
    h('tr', {}, h('th'), h('th', {}, t('axis.pitch')), h('th', {}, t('axis.roll')), h('th', {}, t('axis.yaw'))),
    ...rows.map((label, i) => h('tr', {}, h('th', {}, label), ...cells[i]!)),
    h('tr', {}, h('th', {}, t('causal.tilt')), tilt),
    h('tr', {}, h('th', {}, t('causal.vertical')), vertical),
  );
  const items = (['read.alt', 'read.speed', 'read.climb', 'read.tilt', 'read.thrust', 'read.ground', 'read.roof'] as const).map((key) => {
    const k = t(key);
    const dd = h('dd');
    readout.append(h('dt', {}, k), dd);
    return dd;
  });

  /** `rotation0`: pitch integral at the attempt start, so the OSD shows how far into the flip we are. */
  const scale = createGoggleOsd();
  return (s: FlightSample, armed: boolean, rotation0: number, arena: Arena, goggle: GoggleSettings, drone: DroneSpec): void => {
    scale(s, goggle);
    const r = readings(s, drone);
    const sticks = [s.input.pitch * 100, s.input.roll * 100, s.input.yaw * 100];
    const target = [r.targetRates.pitch, r.targetRates.roll, r.targetRates.yaw];
    const actual = [r.actualRates.pitch, r.actualRates.roll, r.actualRates.yaw];
    [sticks, target, actual].forEach((values, row) => values.forEach((v, col) => setText(cells[row]![col]!, fmt(v))));
    setText(tilt, `${fmt(r.tilt)}°`);
    setText(vertical, `${t('causal.weight', { v: fmt(r.thrustVertical, 1), w: fmt(r.weight, 1) })}${r.thrustVertical < 0 ? t('causal.down') : ''}`);
    vertical.classList.toggle('down', r.thrustVertical < 0);

    const [alt, speed, climb, tiltEl, thrust, ground, roof] = items as HTMLElement[] as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
    const radius = collisionRadiusM(DEFAULT_DRONE);
    setText(ground, `${fmt(r.altitude - radius, 1)} m`);
    const top = ceilingAt(arena, s.state.pos.x, s.state.pos.z);
    setText(roof, top === null ? '—' : `${fmt(top - r.altitude - radius, 1)} m`);
    setText(alt, `${fmt(r.altitude, 2)} m`);
    setText(speed, `${fmt(r.speed, 1)} m/s`);
    setText(climb, `${fmt(r.climb, 1)} m/s`);
    setText(tiltEl, `${fmt(r.tilt)}°`);
    setText(thrust, `${fmt(r.thrust, 1)} N`);

    // CREAFLY：OSD 文字可翻譯（繁中：油門、高度、已解鎖…；原作固定英文）
    setText(osd.throttle, `${t('osd.thr')} ${fmt(s.input.throttle * 100)}%`);
    setText(osd.alt, `${t('osd.alt')} ${fmt(r.altitude, 1)} m`);
    setText(osd.arm, `${t(armed ? 'osd.armed' : 'osd.disarmed')} · ${flightModeName(s.input.mode).toUpperCase()}`);
    setText(osd.rot, `${t('osd.rot')} ${fmt(Math.abs(s.rotation.pitch - rotation0))}°  ${t('osd.tilt')} ${fmt(r.tilt)}°`);
    setText(osd.time, `${(s.t / 1000).toFixed(1)} s`);
    // CREAFLY：擬真電池：電壓（每顆）、已用 mAh；負載下每顆 < 3.5 V 變紅閃，剩不到兩成提示降落
    const b = s.battery;
    osd.bat.hidden = !b;
    if (b) {
      const cell = b.volts / b.cells;
      const landNow = b.soc < LAND_SOC;
      setText(osd.bat, `${b.volts.toFixed(1)}V ${cell.toFixed(2)}V/${t('osd.cell')} ${fmt(b.usedMah)}mAh${landNow ? ` ${t('osd.batLand')}` : ''}`);
      osd.bat.classList.toggle('low', cell < LOW_CELL_V || landNow);
    }

    overlay.hidden = !s.state.crashed;
    setText(reason, s.state.crashed ? t('crash.title', { reason: s.state.crashReason ?? '' }) : '');
    // CREAFLY：殘骸停住後改成上方橫幅（看得到翻龜），並提示怎麼再飛
    const resting = s.state.crashed && s.state.landed;
    overlay.classList.toggle('banner', resting);
    setText(crashHint, !resting ? '' : isUpright(s.state) ? t(s.state.rearm ? 'crash.hintRearm' : 'crash.hintUpright')
      : `${t('crash.hintTurtle')}${s.input.turtle ? `（${t('crash.turtleOn')}）` : ''}`);
  };
}
