import { t } from '../i18n/i18n';
import type { ControlFrame } from '../input/types';
/** Who flew the sticks shown: the pilot, the demo, or a mistake demo (then the overlay is the correct one). */
export type SticksBy = 'pilot' | 'demo' | 'mistake';
import { byId, setText } from './dom';
import { percent, stickPoints, type StickPoint } from './stick-model';
import { STICK_LAYOUT, type StickFunction, type StickMode } from '../input/stick-mode';

export const TRAIL_MS = 1000;

interface TrailPoint extends StickPoint {
  t: number;
}

const DEMO_COLOR = '#ff9800';

function drawStick(canvas: HTMLCanvasElement, trail: TrailPoint[], now: number, live: boolean, demo: StickPoint | null): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  const { width: w, height: hgt } = canvas;
  ctx.clearRect(0, 0, w, hgt);
  ctx.strokeStyle = '#5f6368';
  ctx.strokeRect(0.5, 0.5, w - 1, hgt - 1);
  ctx.strokeStyle = '#3c4043';
  ctx.beginPath();
  ctx.moveTo(w / 2, 0);
  ctx.lineTo(w / 2, hgt);
  ctx.moveTo(0, hgt / 2);
  ctx.lineTo(w, hgt / 2);
  ctx.stroke();
  const px = (p: StickPoint) => [(p.left / 100) * w, (p.top / 100) * hgt] as const;
  for (let i = 1; i < trail.length; i++) {
    const age = (now - trail[i]!.t) / TRAIL_MS;
    ctx.strokeStyle = `rgba(79,195,247,${Math.max(0, 0.8 * (1 - age))})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(...px(trail[i - 1]!));
    ctx.lineTo(...px(trail[i]!));
    ctx.stroke();
  }
  if (demo) {
    ctx.strokeStyle = DEMO_COLOR;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(...px(demo), 10, 0, Math.PI * 2);
    ctx.stroke();
  }
  const last = trail[trail.length - 1];
  if (!last) return;
  ctx.fillStyle = live ? '#4fc3f7' : '#5f6368';
  ctx.beginPath();
  ctx.arc(...px(last), 8, 0, Math.PI * 2);
  ctx.fill();
}

/** Virtual sticks in the pilot's stick mode with the last second of movement; the demo's sticks as an orange ring. */
/**
 * `by`: who flew `frame`. A correct demo shows no overlay (it would sit on the same spot); a mistake
 * demo shows the correct sticks as the overlay. The legend names both.
 */
export function createStickView(stickMode: () => StickMode): (frame: ControlFrame | null, armed: boolean, now: number, demo: ControlFrame | null, by: SticksBy) => void {
  const canvases = { left: byId<HTMLCanvasElement>('stick-left'), right: byId<HTMLCanvasElement>('stick-right') };
  const trails: Record<'left' | 'right', TrailPoint[]> = { left: [], right: [] };
  const readout = {
    throttle: byId('v-throttle'), yaw: byId('v-yaw'), pitch: byId('v-pitch'), roll: byId('v-roll'),
  };
  const arm = byId('v-arm');
  // <dt>name</dt><dd>value</dd> per function, taken once from the markup: moved nodes lose their siblings.
  const names = Object.fromEntries((Object.keys(readout) as StickFunction[]).map((fn) => [fn, readout[fn].previousElementSibling!])) as Record<StickFunction, Element>;
  const pairOf = (fn: StickFunction) => [names[fn], readout[fn]];
  let laidOut: StickMode | null = null;
  const legend = { main: byId('legend-main'), overlay: byId('legend-overlay'), overlayWrap: byId('legend-overlay-wrap') };

  return (frame, armed, now, demo, by) => {
    const mode = stickMode();
    if (mode !== laidOut) { // the readouts move under the stick that carries them
      laidOut = mode;
      for (const side of ['left', 'right'] as const) {
        const { vertical, horizontal } = STICK_LAYOUT[mode][side];
        canvases[side].nextElementSibling!.replaceChildren(...pairOf(vertical), ...pairOf(horizontal));
        trails[side] = [];
      }
    }
    const demoPoints = demo && by !== 'demo' ? stickPoints(demo, mode) : null;
    setText(legend.main, t(by === 'pilot' ? 'sticks.you' : by === 'demo' ? 'sticks.demoLegend' : 'sticks.mistake'));
    setText(legend.overlay, t(by === 'mistake' ? 'sticks.correct' : 'sticks.demoLegend'));
    legend.overlayWrap.hidden = by === 'demo';
    if (frame) {
      const points = stickPoints(frame, mode);
      for (const side of ['left', 'right'] as const) {
        trails[side].push({ ...points[side], t: now });
      }
      setText(readout.throttle, percent(frame.throttle));
      setText(readout.yaw, percent(frame.yaw));
      setText(readout.pitch, percent(frame.pitch));
      setText(readout.roll, percent(frame.roll));
    } else {
      for (const el of Object.values(readout)) setText(el, '—');
    }
    for (const side of ['left', 'right'] as const) {
      trails[side] = trails[side].filter((p) => now - p.t <= TRAIL_MS);
      drawStick(canvases[side], trails[side], now, frame !== null, demoPoints?.[side] ?? null);
    }
    setText(arm, t(armed ? 'osd.armed' : 'osd.disarmed'));
    arm.classList.toggle('armed', armed);
  };
}
