import type { CameraSettings } from '../config/settings';
import { CHASE_DISTANCE_RANGE, CHASE_HEIGHT_RANGE, type ViewPrefs } from './view-prefs';
import type { ArenaId } from '../physics/arena';
import { DEFAULT_RIG, EXTERNAL_VIEWS, orbitPitchRange, viewLabel, ZOOM_RANGE, type RigSettings } from '../render/camera-rig';
import type { GoggleSettings } from '../render/scene-view';
import { byId, h, isTyping } from './dom';

export interface ViewSettings {
  rig: RigSettings;
  goggle: GoggleSettings;
  droneScale: number;
}

export interface ViewCallbacks {
  onArena(id: ArenaId): void;
  onDroneScale(scale: number): void;
  onShadows(on: boolean): void;
  onReset(): void;
  onCamera(c: CameraSettings): void; // goggle uptilt/FOV changed (saved with the settings)
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Wires the camera/goggle/arena controls, starting from (and saving to) the remembered `prefs`. They never touch simulation state. */
export function createViewControls(camera: CameraSettings, prefs: ViewPrefs, savePrefs: (c: Partial<ViewPrefs>) => void, cb: ViewCallbacks): ViewSettings {
  const settings: ViewSettings = {
    rig: { ...DEFAULT_RIG, view: prefs.view, chaseDistance: prefs.chaseDistance, chaseHeight: prefs.chaseHeight },
    goggle: { ...camera },
    droneScale: prefs.droneScale,
  };
  const viewButtons = byId('view-buttons');
  const chase = byId('chase-settings');
  const buttons = EXTERNAL_VIEWS.map((view) => h('button', {
    onclick: () => {
      settings.rig.view = view;
      resetOrbit();
      sync();
    },
  }, viewLabel(view)));
  viewButtons.append(...buttons);
  const resetOrbit = () => {
    settings.rig.orbitYawDeg = 0;
    settings.rig.orbitPitchDeg = 0;
  };
  const sync = () => {
    savePrefs({ view: settings.rig.view });
    buttons.forEach((b, i) => b.classList.toggle('on', EXTERNAL_VIEWS[i] === settings.rig.view));
    chase.hidden = settings.rig.view !== 'chase';
  };
  sync();

  const zoom = (factor: number) => {
    settings.rig.zoom = clamp(settings.rig.zoom * factor, ...ZOOM_RANGE);
  };
  byId('zoom-in').addEventListener('click', () => zoom(1 / 1.25));
  byId('zoom-out').addEventListener('click', () => zoom(1.25));
  byId('ext-canvas').addEventListener('wheel', (e) => {
    e.preventDefault();
    zoom(Math.exp(e.deltaY * 0.001));
  }, { passive: false });
  dragToOrbit(byId('ext-canvas'), settings.rig);
  byId('ext-canvas').addEventListener('dblclick', resetOrbit);

  const number = (id: string, initial: number, apply: (v: number) => void) => {
    const el = byId<HTMLInputElement>(id);
    el.value = String(initial);
    el.addEventListener('input', () => {
      if (el.value !== '' && Number.isFinite(Number(el.value))) apply(Number(el.value));
    });
    return el;
  };
  number('chase-distance', prefs.chaseDistance, (v) => savePrefs({ chaseDistance: (settings.rig.chaseDistance = clamp(v, ...CHASE_DISTANCE_RANGE)) }));
  number('chase-height', prefs.chaseHeight, (v) => savePrefs({ chaseHeight: (settings.rig.chaseHeight = clamp(v, ...CHASE_HEIGHT_RANGE)) }));

  const slider = (id: string, initial: number, apply: (v: number) => void) => {
    const el = byId<HTMLInputElement>(id);
    const out = byId<HTMLOutputElement>(`${id}-v`);
    el.value = String(initial);
    out.value = String(initial);
    el.addEventListener('input', () => {
      apply(Number(el.value));
      out.value = el.value;
    });
  };
  slider('uptilt', settings.goggle.uptiltDeg, (v) => cb.onCamera({ ...settings.goggle, uptiltDeg: (settings.goggle.uptiltDeg = v) }));
  slider('fov', settings.goggle.fovDeg, (v) => cb.onCamera({ ...settings.goggle, fovDeg: (settings.goggle.fovDeg = v) }));

  const scale = byId<HTMLSelectElement>('drone-scale');
  scale.value = String(prefs.droneScale);
  scale.addEventListener('change', () => {
    settings.droneScale = Number(scale.value);
    savePrefs({ droneScale: settings.droneScale });
    cb.onDroneScale(settings.droneScale);
  });
  const shadows = byId<HTMLInputElement>('shadows');
  shadows.checked = prefs.shadows;
  shadows.addEventListener('change', () => {
    savePrefs({ shadows: shadows.checked });
    cb.onShadows(shadows.checked);
  });
  const arena = byId<HTMLSelectElement>('arena-select');
  arena.value = prefs.arena; // the session already starts there
  arena.addEventListener('change', () => {
    savePrefs({ arena: arena.value as ArenaId });
    cb.onArena(arena.value as ArenaId);
  });
  for (const id of ['reset-btn', 'reset-corner']) byId(id).addEventListener('click', () => cb.onReset());
  window.addEventListener('keydown', (e) => {
    if (isTyping(e) || e.repeat) return;
    if (e.code === 'KeyR') cb.onReset();
    if (e.code === 'KeyC') {
      settings.rig.view = EXTERNAL_VIEWS[(EXTERNAL_VIEWS.indexOf(settings.rig.view) + 1) % EXTERNAL_VIEWS.length]!;
      resetOrbit();
      sync();
    }
  });
  return settings;
}

const ORBIT_DEG_PER_PX = 0.3;

/** Left-drag on the external view rotates the camera around the craft (grab-the-scene feel). */
function dragToOrbit(canvas: HTMLElement, rig: RigSettings): void {
  let last: { x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    last = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('dragging');
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!last) return;
    rig.orbitYawDeg = (rig.orbitYawDeg - (e.clientX - last.x) * ORBIT_DEG_PER_PX) % 360;
    const [lo, hi] = orbitPitchRange(rig);
    rig.orbitPitchDeg = clamp(rig.orbitPitchDeg + (e.clientY - last.y) * ORBIT_DEG_PER_PX, lo, hi);
    last = { x: e.clientX, y: e.clientY };
  });
  const end = () => {
    last = null;
    canvas.classList.remove('dragging');
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
}

/** Applies camera settings that changed elsewhere (import, reset to defaults) to the goggle and its sliders. */
export function syncCamera(view: ViewSettings, c: CameraSettings): void {
  view.goggle = { ...c };
  for (const [id, v] of [['uptilt', c.uptiltDeg], ['fov', c.fovDeg]] as const) {
    byId<HTMLInputElement>(id).value = String(v);
    byId<HTMLOutputElement>(`${id}-v`).value = String(v);
  }
}
