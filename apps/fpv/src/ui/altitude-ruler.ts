import { t } from '../i18n/i18n';
import { ceilingAt, type Arena } from '../physics/arena';
import type { FlightSample } from '../sim/sample';
import { byId } from './dom';

const STEPS = [0.5, 1, 2, 5, 10, 20, 50];
const MARKS = [
  { key: 'current', label: 'ruler.current', color: '#4fc3f7' },
  { key: 'start', label: 'ruler.start', color: '#66bb6a' },
  { key: 'max', label: 'ruler.max', color: '#ffb74d' },
  { key: 'min', label: 'ruler.min', color: '#ef5350' },
] as const;

/** Range of the ruler: floor to a bit above the highest point, clamped to the ceiling indoors. */
export function rulerRange(peak: number, ceiling: number | null): { hi: number; step: number } {
  const want = Math.max(3, peak * 1.25);
  const hi = ceiling === null ? want : Math.min(ceiling, want);
  const step = STEPS.find((s) => hi / s <= 6) ?? 100;
  return { hi, step };
}

/** Altitude scale beside the external view (spec 高度尺 + 淨空). */
export function createAltitudeRuler(): (samples: readonly FlightSample[], current: FlightSample, arena: Arena, radius: number) => void {
  const canvas = byId<HTMLCanvasElement>('alt-ruler');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  return (samples, current, arena, radius) => {
    const w = canvas.clientWidth;
    const hgt = canvas.clientHeight;
    if (w > 0 && hgt > 0 && (canvas.width !== w || canvas.height !== hgt)) {
      canvas.width = w;
      canvas.height = hgt;
    }
    const alts = samples.map((s) => s.state.pos.y);
    const values = {
      current: current.state.pos.y,
      start: samples[0]?.state.pos.y ?? current.state.pos.y,
      max: alts.length ? Math.max(...alts) : current.state.pos.y,
      min: alts.length ? Math.min(...alts) : current.state.pos.y,
    };
    const roof = ceilingAt(arena, current.state.pos.x, current.state.pos.z); // the dome roof curves
    const { hi, step } = rulerRange(Math.max(values.max, values.current), roof);
    const top = 8;
    const bottom = canvas.height - 34;
    const y = (alt: number) => bottom - (Math.max(0, Math.min(hi, alt)) / hi) * (bottom - top);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#8a929c';
    ctx.fillStyle = '#c4c9cf';
    ctx.font = '10px system-ui';
    ctx.beginPath();
    ctx.moveTo(22, top);
    ctx.lineTo(22, bottom);
    for (let a = 0; a <= hi + 1e-6; a += step) {
      ctx.moveTo(18, y(a));
      ctx.lineTo(26, y(a));
      ctx.fillText(`${a}`, 2, y(a) + 3);
    }
    ctx.stroke();
    if (roof !== null && hi >= roof) {
      ctx.fillStyle = '#ef5350';
      ctx.fillRect(10, top - 2, canvas.width - 14, 2);
    }
    let lastLabelY = -99;
    // Top to bottom, so each label only has to clear the one above it.
    for (const m of [...MARKS].sort((a, b) => y(values[a.key]) - y(values[b.key]))) {
      const my = y(values[m.key]);
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.moveTo(24, my);
      ctx.lineTo(32, my - 4);
      ctx.lineTo(32, my + 4);
      ctx.fill();
      const ly = Math.abs(my - lastLabelY) < 11 ? lastLabelY + 11 : my; // keep labels from overlapping
      ctx.fillText(`${t(m.label)} ${values[m.key].toFixed(1)}`, 34, ly + 3);
      lastLabelY = ly;
    }
    ctx.fillStyle = '#e8eaed';
    ctx.fillText(t('ruler.ground', { v: (values.current - radius).toFixed(1) }), 2, canvas.height - 20);
    if (roof !== null) ctx.fillText(t('ruler.roof', { v: (roof - values.current - radius).toFixed(1) }), 2, canvas.height - 6);
  };
}
