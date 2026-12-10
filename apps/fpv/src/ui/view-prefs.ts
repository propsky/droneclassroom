import { FLIGHT_MODES, type FlightMode } from '../fc/level';
import type { KeyValueStore } from '../input/profile-store';
import { ARENAS, type ArenaId } from '../physics/arena';
import { EXTERNAL_VIEWS, type ExternalView } from '../render/camera-rig';
import { PLAYBACK_SPEEDS } from '../record/player';

/** View and flight choices remembered between visits (this browser only). */
export interface ViewPrefs {
  view: ExternalView;
  chaseDistance: number; // m
  chaseHeight: number; // m
  droneScale: number;
  flightMode: FlightMode;
  arena: ArenaId;
  replaySpeed: number;
  shadows: boolean; // lamp/sun shadows (off for slow GPUs)
}

// CREAFLY：改用新 key，之前開過 V2 的瀏覽器也會拿到下面的新預設（舊 key 'fpv-trainer.view' 不再讀）
export const VIEW_PREFS_KEY = 'creafly-v2.view';
// CREAFLY：教室預設（原版 top-side／2×／angle／dome）。Chase 跟在機尾、機體 3 倍、草地有樹和氣球看得出遠近，
// DJI P 油門置中定高、最快爬升 4 m/s，鍵盤也飛得穩。第 2 級以上的特技仍自動用 Acro（app.ts）。
export const DEFAULT_VIEW_PREFS: ViewPrefs = {
  view: 'chase', chaseDistance: 5, chaseHeight: 1, droneScale: 3, flightMode: 'dji-p', arena: 'grass', replaySpeed: 1, shadows: true,
};
export const CHASE_DISTANCE_RANGE = [0.5, 20] as const;
export const CHASE_HEIGHT_RANGE = [-2, 10] as const;
const DRONE_SCALES = [1, 2, 3, 4] as const;

const inRange = (v: unknown, [lo, hi]: readonly [number, number]) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const oneOf = <T>(v: unknown, list: readonly T[]): v is T => list.includes(v as T);

/** Keeps each stored field that is valid; anything else falls back to its default. */
function fromStored(raw: unknown): ViewPrefs {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_VIEW_PREFS;
  return {
    view: oneOf(o.view, EXTERNAL_VIEWS) ? o.view : d.view,
    chaseDistance: inRange(o.chaseDistance, CHASE_DISTANCE_RANGE) ? (o.chaseDistance as number) : d.chaseDistance,
    chaseHeight: inRange(o.chaseHeight, CHASE_HEIGHT_RANGE) ? (o.chaseHeight as number) : d.chaseHeight,
    droneScale: oneOf(o.droneScale, DRONE_SCALES) ? o.droneScale : d.droneScale,
    flightMode: oneOf(o.flightMode, FLIGHT_MODES) ? o.flightMode : d.flightMode,
    arena: typeof o.arena === 'string' && o.arena in ARENAS ? (o.arena as ArenaId) : d.arena,
    replaySpeed: oneOf(o.replaySpeed, PLAYBACK_SPEEDS) ? o.replaySpeed : d.replaySpeed,
    shadows: typeof o.shadows === 'boolean' ? o.shadows : d.shadows,
  };
}

/**
 * Stored choices, then URL overrides (?view=, ?arena=, ?flight=, ?speed=, bookmarkable). An unreadable
 * stored copy is reported in the console and the defaults are used.
 */
export function loadViewPrefs(storage: KeyValueStore | null, search: string): ViewPrefs {
  let raw: unknown = null;
  try {
    raw = JSON.parse(storage?.getItem(VIEW_PREFS_KEY) ?? 'null');
  } catch (e) {
    console.warn('Saved view preferences unreadable; using defaults.', e);
  }
  let prefs = fromStored(raw);
  const url = new URLSearchParams(search);
  for (const [key, param] of [['view', 'view'], ['arena', 'arena'], ['flightMode', 'flight'], ['replaySpeed', 'speed']] as const) {
    const v = url.get(param);
    const value = key === 'replaySpeed' && v !== null ? Number(v) : v;
    const tried = v === null ? prefs : fromStored({ ...prefs, [key]: value });
    if (tried[key] === value) prefs = tried; // an invalid value leaves the stored choice alone
  }
  return prefs;
}

/** Applies a change to `prefs` and stores the whole set. */
export function viewPrefsSaver(storage: KeyValueStore | null, prefs: ViewPrefs): (change: Partial<ViewPrefs>) => void {
  return (change) => {
    Object.assign(prefs, change);
    storage?.setItem(VIEW_PREFS_KEY, JSON.stringify(prefs));
  };
}
