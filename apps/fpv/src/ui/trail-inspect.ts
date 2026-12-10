import { FEATURES } from '../config/features';
import { t } from '../i18n/i18n';
import { tiltDeg } from '../math/quat';
import { length, vec3 } from '../math/vec3';
import { rotate } from '../math/quat';
import type { SceneView } from '../render/scene-view';
import type { FlightSample } from '../sim/sample';
import { byId, h } from './dom';

const CLICK_SLOP_PX = 4; // a drag beyond this orbits the camera instead of jumping

/**
 * Hover the trail in the external view to see the state there; click to jump to that moment
 * (replay, all panels follow). Off when FEATURES.trailInspect is false.
 */
export function createTrailInspect(scene: SceneView, seek: (t: number) => void): (samples: readonly FlightSample[]) => void {
  if (!FEATURES.trailInspect) return () => {};
  const canvas = byId<HTMLCanvasElement>('ext-canvas');
  const tip = h('div', { class: 'trail-tip' });
  tip.hidden = true;
  canvas.parentElement!.append(tip);
  let samples: readonly FlightSample[] = [];
  let hovered: FlightSample | null = null;
  let down: { x: number; y: number } | null = null;
  const show = (e: PointerEvent) => {
    const i = scene.pickTrail(e.clientX, e.clientY, samples);
    hovered = i === null ? null : samples[i]!;
    canvas.classList.toggle('on-trail', !!hovered);
    tip.hidden = !hovered;
    if (!hovered) return;
    const s = hovered;
    const ty = rotate(s.state.q, vec3(0, s.thrust, 0)).y;
    tip.textContent = [
      `${((s.t - samples[0]!.t) / 1000).toFixed(2)} s`,
      `${t('read.alt')} ${s.state.pos.y.toFixed(2)} m`,
      `${t('read.speed')} ${length(s.state.vel).toFixed(1)} m/s`,
      `${t('read.tilt')} ${tiltDeg(s.state.q).toFixed(0)}°`,
      `Throttle ${(s.input.throttle * 100).toFixed(0)}%`,
      `${t('causal.vertical')} ${ty.toFixed(1)} N`,
      t('trail.clickToJump'),
    ].join('\n');
    const r = canvas.getBoundingClientRect();
    tip.style.left = `${e.clientX - r.left + 14}px`;
    tip.style.top = `${e.clientY - r.top + 14}px`;
  };
  canvas.addEventListener('pointermove', (e) => (e.buttons === 0 ? show(e) : (tip.hidden = true)));
  canvas.addEventListener('pointerleave', () => (tip.hidden = true));
  canvas.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
  canvas.addEventListener('pointerup', (e) => {
    const click = down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < CLICK_SLOP_PX;
    down = null;
    if (click && hovered) seek(hovered.t);
  });
  return (current) => (samples = current);
}
