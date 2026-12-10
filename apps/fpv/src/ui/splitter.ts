import type { KeyValueStore } from '../input/profile-store';

export interface SplitOptions {
  storageKey: string;
  defaultPct: number; // left share, %
  minPct: number;
  maxPct: number;
}

export const clampPct = (v: number, o: SplitOptions): number => Math.max(o.minPct, Math.min(o.maxPct, v));

/**
 * Drag the handle to set the left share of `container` (CSS var --split); both sides adapt.
 * Double-click restores the default. The share is remembered locally.
 */
export function createSplitter(container: HTMLElement, handle: HTMLElement, storage: KeyValueStore | null, o: SplitOptions): void {
  const set = (pct: number) => container.style.setProperty('--split', `${clampPct(pct, o).toFixed(1)}%`);
  const saved = Number(storage?.getItem(o.storageKey));
  set(Number.isFinite(saved) && saved > 0 ? saved : o.defaultPct);
  let dragging = false;
  const pctAt = (clientX: number) => {
    const r = container.getBoundingClientRect();
    return ((clientX - r.left) / r.width) * 100;
  };
  handle.addEventListener('pointerdown', (e) => {
    dragging = true;
    handle.setPointerCapture(e.pointerId);
    handle.classList.add('dragging');
  });
  handle.addEventListener('pointermove', (e) => dragging && set(pctAt(e.clientX)));
  const end = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    handle.classList.remove('dragging');
    const pct = clampPct(pctAt(e.clientX), o);
    set(pct);
    storage?.setItem(o.storageKey, pct.toFixed(1));
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
  handle.addEventListener('dblclick', () => {
    set(o.defaultPct);
    storage?.removeItem(o.storageKey);
  });
}

/**
 * Three tracks along one axis: [flex | handle1 | first | handle2 | second]. `flex` takes the
 * rest (1fr); `first` and `second` have px sizes in CSS vars on `host`. Handle 1 trades
 * flex ↔ first; handle 2 trades first ↔ second only. Remembered locally; double-click resets.
 */
export interface TrackOptions {
  axis: 'x' | 'y';
  host: HTMLElement; // where the CSS vars are set
  flex: HTMLElement; // the 1fr track, measured when a drag starts
  handles: [HTMLElement, HTMLElement];
  vars: [string, string]; // e.g. ['--h-mid', '--h-lower']
  defaults: [number, number]; // px
  mins: [flex: number, first: number, second: number]; // px
  storageKey: string;
}

export function createTrackResizers(o: TrackOptions, storage: KeyValueStore | null): void {
  let size: [number, number] = [...o.defaults];
  try {
    const saved = JSON.parse(storage?.getItem(o.storageKey) ?? 'null') as unknown;
    if (Array.isArray(saved) && saved.length === 2 && saved.every(Number.isFinite)) size = [saved[0], saved[1]];
  } catch (e) {
    console.warn(`Saved sizes for ${o.storageKey} unreadable; using defaults.`, e);
  }
  const apply = () => o.vars.forEach((v, i) => o.host.style.setProperty(v, `${Math.round(size[i]!)}px`));
  const at = (e: PointerEvent) => (o.axis === 'x' ? e.clientX : e.clientY);
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const [minFlex, minA, minB] = o.mins;
  o.handles.forEach((handle, which) => {
    let start: { a: number; b: number; flex: number; p: number } | null = null;
    handle.addEventListener('pointerdown', (e) => {
      const r = o.flex.getBoundingClientRect();
      start = { a: size[0], b: size[1], flex: o.axis === 'x' ? r.width : r.height, p: at(e) };
      handle.setPointerCapture(e.pointerId);
      handle.classList.add('dragging');
    });
    handle.addEventListener('pointermove', (e) => {
      if (!start) return;
      const d = at(e) - start.p;
      if (which === 0) size = [clamp(start.a - d, minA, start.a + start.flex - minFlex), start.b];
      else {
        const a = clamp(start.a + d, minA, start.a + start.b - minB);
        size = [a, start.a + start.b - a];
      }
      apply();
    });
    const end = () => {
      if (!start) return;
      start = null;
      handle.classList.remove('dragging');
      storage?.setItem(o.storageKey, JSON.stringify(size.map(Math.round)));
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
    handle.addEventListener('dblclick', () => {
      size = [...o.defaults];
      apply();
      storage?.removeItem(o.storageKey);
    });
  });
  apply();
}
