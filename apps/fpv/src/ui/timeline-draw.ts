import { t } from '../i18n/i18n';
import type { LossReport } from '../analysis/altitude-loss';
import { PHASE_COLOR } from '../render/trail-color';
import type { FlightSample } from '../sim/sample';

export const CURVES = [
  { key: 'pitch', label: 'tl.pitch', color: '#4fc3f7' },
  { key: 'throttle', label: 'tl.throttle', color: '#ffd54f' },
  { key: 'rotation', label: 'tl.rotation', color: '#ef5350' },
  { key: 'altitude', label: 'tl.altitude', color: '#66bb6a' },
] as const;

const LOSS_FILL = { 'thrust-down': 'rgba(255,23,68,0.28)', 'low-thrust': 'rgba(255,152,0,0.25)', 'late-brake': 'rgba(171,71,188,0.28)', braking: 'rgba(0,0,0,0)' };
export const MIN_SPAN_MS = 3000;

export interface TimeAxis {
  t0: number;
  t1: number;
  x(t: number): number;
  t(x: number): number;
}

export function timeAxis(samples: readonly FlightSample[], width: number): TimeAxis {
  const t0 = samples[0]?.t ?? 0;
  const t1 = Math.max((samples[samples.length - 1]?.t ?? 0), t0 + MIN_SPAN_MS);
  const pad = 4;
  const w = Math.max(1, width - pad * 2);
  return { t0, t1, x: (t) => pad + ((t - t0) / (t1 - t0)) * w, t: (x) => t0 + ((x - pad) / w) * (t1 - t0) };
}

/** Draws the curves, loss bands, brake marker, phase strip and cursor for one recording. */
export function drawTimeline(ctx: CanvasRenderingContext2D, samples: readonly FlightSample[], cursorT: number, loss: LossReport | null): void {
  const { width: w, height: h } = ctx.canvas;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#11151a';
  ctx.fillRect(0, 0, w, h);
  if (samples.length < 2) return;
  const axis = timeAxis(samples, w);
  const plotH = h - 8;
  for (const seg of loss?.segments ?? []) {
    ctx.fillStyle = LOSS_FILL[seg.kind];
    ctx.fillRect(axis.x(seg.from), 0, Math.max(1, axis.x(seg.to) - axis.x(seg.from)), plotH);
  }
  ctx.strokeStyle = '#2b313a';
  ctx.beginPath();
  ctx.moveTo(0, plotH / 2);
  ctx.lineTo(w, plotH / 2);
  ctx.stroke();
  const p0 = samples[0]!.rotation.pitch;
  const alts = samples.map((s) => s.state.pos.y);
  const lo = Math.min(...alts);
  const hi = Math.max(lo + 1, ...alts);
  const value: Record<(typeof CURVES)[number]['key'], (s: FlightSample) => number> = {
    pitch: (s) => (s.input.pitch + 1) / 2,
    throttle: (s) => s.input.throttle,
    rotation: (s) => Math.min(1, Math.abs(s.rotation.pitch - p0) / 400),
    altitude: (s) => (s.state.pos.y - lo) / (hi - lo),
  };
  const stride = Math.max(1, Math.floor(samples.length / w));
  for (const c of CURVES) {
    ctx.strokeStyle = c.color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < samples.length; i += stride) {
      const s = samples[i]!;
      const y = 2 + (1 - value[c.key](s)) * (plotH - 4);
      if (i === 0) ctx.moveTo(axis.x(s.t), y);
      else ctx.lineTo(axis.x(s.t), y);
    }
    ctx.stroke();
  }
  // 90° gridlines for the rotation curve make "每 90° 認姿態" visible.
  ctx.fillStyle = 'rgba(239,83,80,0.6)';
  ctx.font = '10px system-ui';
  for (const deg of [90, 180, 270, 360]) ctx.fillText(`${deg}°`, w - 30, 2 + (1 - deg / 400) * (plotH - 4) + 3);
  for (let i = 0; i < samples.length; i += stride) {
    const s = samples[i]!;
    ctx.fillStyle = PHASE_COLOR[s.phase] ?? PHASE_COLOR.free!;
    ctx.fillRect(axis.x(s.t), h - 6, Math.max(1, stride * (w / samples.length)) + 1, 6);
  }
  if (loss?.brakeT != null) {
    ctx.strokeStyle = '#ffffff';
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(axis.x(loss.brakeT), 0);
    ctx.lineTo(axis.x(loss.brakeT), plotH);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(t('tl.brake'), axis.x(loss.brakeT) + 3, 10);
  }
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(axis.x(cursorT), 0);
  ctx.lineTo(axis.x(cursorT), h);
  ctx.stroke();
}
