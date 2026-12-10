import { t } from '../i18n/i18n';
import { DEFAULT_DRONE, type DroneSpec } from './drone';
import { droneFromSetup, type DroneSetup } from './drone-setup';
import { WIND_FROM, type Wind } from '../physics/wind';
import type { FcSettings } from '../fc/command';
import { BETAFLIGHT_DEFAULT, LINEAR_PHASE2, rateProfileProblem, type AxisRates, type RateProfile } from '../fc/rates';
import { DEFAULT_THROTTLE, throttleProblem, type ThrottleSettings } from '../fc/throttle';
import { BATTERY_CAPACITIES, BATTERY_CELLS, DEFAULT_BATTERY, type BatterySpec } from '../physics/battery';
import type { FlightModel } from '../physics/flight-model';
import { QUAD } from '../physics/quad';

export const SETTINGS_VERSION = 2;
export const PROFILE_SLOTS = 3;

export interface CameraSettings {
  uptiltDeg: number; // 0..60
  fovDeg: number; // horizontal, 70..150
}

/** Everything the pilot tunes; saved locally and exported/imported as JSON. */
export interface UserSettings {
  version: number;
  rateProfiles: RateProfile[]; // exactly PROFILE_SLOTS
  activeProfile: number;
  throttle: ThrottleSettings;
  camera: CameraSettings;
  drone: DroneSetup | null; // null = the default 5" craft (exactly; tricks are tuned on it)
  wind: Wind; // on the open field when you fly (demos fly in still air; indoors there is none)
  battery: BatterySettings; // CREAFLY：擬真電池（預設關）
  physics: PhysicsId; // CREAFLY：飛行物理（預設原作的教學模型）
}

/** CREAFLY：飛行物理。teaching＝原作（角速度直接追目標）；realistic＝四馬達、PID、槳洗（physics/quad.ts）。 */
export const PHYSICS_IDS = ['teaching', 'realistic'] as const;
export type PhysicsId = (typeof PHYSICS_IDS)[number];

/** 飛行用的模型（教學模型是 undefined＝FlightSim 的預設）。 */
export const activeFlight = (s: UserSettings): FlightModel | undefined => (s.physics === 'realistic' ? QUAD : undefined);

/** CREAFLY：擬真電池設定；關著時是原作的無限電量。 */
export interface BatterySettings extends BatterySpec {
  enabled: boolean;
}

/** 飛行用的電池規格（關著是 undefined）。 */
export const activeBattery = (s: UserSettings): BatterySpec | undefined => (s.battery.enabled ? { cells: s.battery.cells, capacityMah: s.battery.capacityMah } : undefined);

export const DEFAULT_SETTINGS: UserSettings = {
  version: SETTINGS_VERSION,
  rateProfiles: [BETAFLIGHT_DEFAULT, LINEAR_PHASE2, { ...BETAFLIGHT_DEFAULT, name: 'Custom' }],
  activeProfile: 0,
  throttle: DEFAULT_THROTTLE,
  camera: { uptiltDeg: DEFAULT_DRONE.cameraUptiltDeg, fovDeg: 120 },
  drone: null,
  wind: { speed: 1, from: 'head', gust: false }, // light air (Beaufort 1)
  battery: { enabled: false, ...DEFAULT_BATTERY },
  physics: 'teaching',
};

export const activeFc = (s: UserSettings): FcSettings => ({ rates: s.rateProfiles[s.activeProfile]!, throttle: s.throttle });

/** The craft flown: the default 5", or the pilot's airframe (validated when saved). */
export const activeDrone = (s: UserSettings): DroneSpec => (s.drone ? (droneFromSetup(s.drone) as DroneSpec) : DEFAULT_DRONE);
export const WIND_SPEEDS = [0, 1, 2, 4, 6, 8] as const; // m/s

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number => (typeof v === 'number' ? v : Number.NaN);

function axisFrom(v: unknown): AxisRates {
  const o = isObj(v) ? v : {};
  return { rcRate: num(o.rcRate), rate: num(o.rate), expo: num(o.expo) };
}

/**
 * Version 1 → 2. Rates: {center, max, expo} were already Actual/linear in Configurator units, so
 * they become {rcRate, rate, expo} unchanged. Throttle: v1's curve is the 2025.12 Bézier with
 * hover = mid; its own min/max had no Betaflight counterpart: max < 1 becomes throttle limit
 * "scale", min is dropped (it was 0 unless changed by hand).
 */
function migrateV1(v: Record<string, unknown>): Record<string, unknown> {
  const axisV2 = (a: unknown) => (isObj(a) ? { rcRate: a.center, rate: a.max, expo: a.expo } : a);
  const profiles = Array.isArray(v.rateProfiles) ? v.rateProfiles.map((p: unknown) => (isObj(p)
    ? { ...p, quickRcExpo: false, roll: axisV2(p.roll), pitch: axisV2(p.pitch), yaw: axisV2(p.yaw) } : p)) : v.rateProfiles;
  const th = isObj(v.throttle) ? v.throttle : {};
  const max = num(th.max);
  const throttle = { curve: 'bezier', mid: th.mid, hover: th.mid, expo: th.expo,
    limitType: max < 1 ? 'scale' : 'off', limitPercent: max < 1 ? Math.max(25, Math.round(max * 100)) : 100 };
  return { ...v, version: SETTINGS_VERSION, rateProfiles: profiles, throttle };
}

function profileFrom(v: unknown, i: number): RateProfile | string {
  if (!isObj(v)) return t('settings.profileFormat', { n: i + 1 });
  const p: RateProfile = {
    name: typeof v.name === 'string' ? v.name.slice(0, 40) : `Profile ${i + 1}`,
    type: v.type as RateProfile['type'],
    quickRcExpo: v.quickRcExpo === true,
    roll: axisFrom(v.roll), pitch: axisFrom(v.pitch), yaw: axisFrom(v.yaw),
  };
  const problem = rateProfileProblem(p);
  return problem ? t('settings.profileProblem', { n: i + 1, problem }) : p;
}

/** Parses untrusted data (storage or an imported file). Returns settings or the reason it is unusable. */
export function validateSettings(input: unknown): UserSettings | string {
  if (!isObj(input)) return t('settings.notObject');
  const v = input.version === 1 ? migrateV1(input) : input;
  if (v.version !== SETTINGS_VERSION) return t('settings.version', { got: String(v.version), need: SETTINGS_VERSION });
  if (!Array.isArray(v.rateProfiles) || v.rateProfiles.length !== PROFILE_SLOTS) return t('settings.profileCount', { n: PROFILE_SLOTS });
  const profiles: RateProfile[] = [];
  for (const [i, raw] of v.rateProfiles.entries()) {
    const p = profileFrom(raw, i);
    if (typeof p === 'string') return p;
    profiles.push(p);
  }
  const active = num(v.activeProfile);
  if (!Number.isInteger(active) || active < 0 || active >= PROFILE_SLOTS) return t('settings.activeRange');
  const raw = isObj(v.throttle) ? v.throttle : {};
  const throttle: ThrottleSettings = {
    curve: raw.curve as ThrottleSettings['curve'], mid: num(raw.mid), hover: num(raw.hover), expo: num(raw.expo),
    limitType: raw.limitType as ThrottleSettings['limitType'], limitPercent: num(raw.limitPercent),
  };
  const tp = throttleProblem(throttle);
  if (tp) return tp;
  const c = isObj(v.camera) ? v.camera : {};
  const camera: CameraSettings = { uptiltDeg: num(c.uptiltDeg), fovDeg: num(c.fovDeg) };
  if (!(camera.uptiltDeg >= 0 && camera.uptiltDeg <= 60)) return t('settings.uptilt');
  if (!(camera.fovDeg >= 70 && camera.fovDeg <= 150)) return t('settings.fov');
  let drone: DroneSetup | null = null; // files from before airframes: the default craft
  if (isObj(v.drone)) {
    drone = { massG: num(v.drone.massG), thrustToWeight: num(v.drone.thrustToWeight), hoverPercent: num(v.drone.hoverPercent), topSpeedKmh: num(v.drone.topSpeedKmh) };
    const problem = droneFromSetup(drone);
    if (typeof problem === 'string') return problem;
  }
  const w = isObj(v.wind) ? v.wind : DEFAULT_SETTINGS.wind;
  const wind: Wind = { speed: num(w.speed), from: w.from as Wind['from'], gust: w.gust === true };
  if (!(wind.speed >= 0 && wind.speed <= 15) || !WIND_FROM.includes(wind.from)) return t('settings.wind');
  const b = isObj(v.battery) ? v.battery : DEFAULT_SETTINGS.battery; // 之前存的設定沒有電池：關
  const battery: BatterySettings = { enabled: b.enabled === true, cells: num(b.cells), capacityMah: num(b.capacityMah) };
  if (!(BATTERY_CELLS as readonly number[]).includes(battery.cells) || !(BATTERY_CAPACITIES as readonly number[]).includes(battery.capacityMah)) return t('settings.battery');
  const physics = (v.physics ?? 'teaching') as PhysicsId; // 之前存的設定沒有這欄：教學模型
  if (!PHYSICS_IDS.includes(physics)) return t('settings.physics');
  return { version: SETTINGS_VERSION, rateProfiles: profiles, activeProfile: active, throttle, camera, drone, wind, battery, physics };
}

export const exportSettings = (s: UserSettings): string => JSON.stringify(s, null, 2);

export function importSettings(text: string): UserSettings {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    throw new Error(t('settings.badJson', { reason: e instanceof Error ? e.message : String(e) }));
  }
  const result = validateSettings(parsed);
  if (typeof result === 'string') throw new Error(t('settings.unusable', { reason: result }));
  return result;
}

