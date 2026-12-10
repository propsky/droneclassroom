import { gogglePose, verticalFov } from '../render/camera-rig';
import { cameraView, elevationDir, headingDeg, horizonSegment, project } from '../render/horizon';
import type { GoggleSettings } from '../render/scene-view';
import type { FlightSample } from '../sim/sample';
import { byId } from './dom';

const LADDER_STEP = 10; // deg between pitch-ladder rungs
const LADDER_ZONE = 0.5; // only rungs in the middle of the picture (screen units from centre), to keep it readable
const TAPE_SPAN = 120; // deg of heading shown across the compass tape
const CARDINAL: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };

/**
 * Flight markings over the goggle image: the true horizon (where the ground meets the sky in
 * this camera, uptilt and FOV included), pitch ladder, horizon sidebars, heading tape, speed
 * and vertical speed. Betaflight's AHI uses the craft attitude instead, so it sits one
 * uptilt angle away from the picture; here the line matches what you see.
 */
export function createGoggleOsd(): (s: FlightSample, goggle: GoggleSettings) => void {
  const canvas = byId<HTMLCanvasElement>('osd-canvas');
  const toggle = byId<HTMLInputElement>('show-osd-scale');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  return (s, goggle) => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w > 0 && h > 0 && (canvas.width !== w || canvas.height !== h)) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.clearRect(0, 0, w, h);
    if (!toggle.checked || w === 0 || h === 0) return;
    const view = cameraView(gogglePose(s.state.pos, s.state.q, goggle.uptiltDeg).q, verticalFov(goggle.fovDeg, w / h), w / h);
    const px = (p: { x: number; y: number }) => ({ x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h });
    ctx.lineWidth = 2;
    ctx.font = '600 12px ui-monospace, monospace';
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 3;
    ctx.strokeStyle = ctx.fillStyle = '#ffffff';

    const seg = horizonSegment(view);
    if (seg) {
      const a = px(seg[0]);
      const b = px(seg[1]);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len }; // along the horizon on screen
      ctx.strokeStyle = '#7CFF6B';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      for (let e = -90 + LADDER_STEP; e < 90; e += LADDER_STEP) {
        if (e === 0) continue;
        const p = project(view, elevationDir(view, e));
        if (!p || Math.hypot(p.x, p.y) > LADDER_ZONE) continue;
        rung(ctx, px(p), u, w * 0.06, w * 0.035, e);
      }
    }
    sidebars(ctx, w, h);
    tape(ctx, headingDeg(s.state.q), w);
    ctx.textAlign = 'left';
    ctx.fillText(`${(Math.hypot(s.state.vel.x, s.state.vel.y, s.state.vel.z) * 3.6).toFixed(0)} km/h`, 10, h / 2 + 4);
    ctx.textAlign = 'right';
    const vy = s.state.vel.y;
    ctx.fillText(`${vy >= 0 ? '↑' : '↓'} ${Math.abs(vy).toFixed(1)} m/s`, w - 10, h / 2 + 4);
  };
}

/** One pitch-ladder rung: two half bars with a centre gap; negative angles dashed. */
function rung(ctx: CanvasRenderingContext2D, c: { x: number; y: number }, u: { x: number; y: number }, gap: number, len: number, deg: number): void {
  ctx.setLineDash(deg < 0 ? [5, 4] : []);
  ctx.beginPath();
  for (const side of [-1, 1]) {
    ctx.moveTo(c.x + side * u.x * gap, c.y + side * u.y * gap);
    ctx.lineTo(c.x + side * u.x * (gap + len), c.y + side * u.y * (gap + len));
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.textAlign = 'center';
  for (const side of [-1, 1]) ctx.fillText(String(Math.abs(deg)), c.x + side * u.x * (gap + len + 14), c.y + side * u.y * (gap + len + 14) + 4);
}

/** Fixed marks either side of the centre (Betaflight-style horizon sidebars). */
function sidebars(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const cy = h / 2;
  ctx.beginPath();
  for (const x of [w * 0.3, w * 0.7]) {
    ctx.moveTo(x, cy - 36);
    ctx.lineTo(x, cy + 36);
    for (let k = -2; k <= 2; k++) {
      ctx.moveTo(x - 4, cy + k * 18);
      ctx.lineTo(x + 4, cy + k * 18);
    }
  }
  ctx.moveTo(w * 0.3 + 6, cy);
  ctx.lineTo(w * 0.3 + 16, cy);
  ctx.moveTo(w * 0.7 - 6, cy);
  ctx.lineTo(w * 0.7 - 16, cy);
  ctx.stroke();
}

/** Heading tape under the top OSD line; N = the direction the craft faced at the start. */
function tape(ctx: CanvasRenderingContext2D, heading: number, w: number): void {
  const y = 40;
  const perDeg = (w * 0.5) / TAPE_SPAN;
  ctx.textAlign = 'center';
  ctx.beginPath();
  for (let d = Math.ceil((heading - TAPE_SPAN / 2) / 10) * 10; d <= heading + TAPE_SPAN / 2; d += 10) {
    const x = w / 2 + (d - heading) * perDeg;
    const deg = ((d % 360) + 360) % 360;
    const major = deg % 30 === 0;
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + (major ? 8 : 4));
    if (major) ctx.fillText(CARDINAL[deg] ?? String(deg), x, y + 20);
  }
  ctx.moveTo(w / 2 - 5, y - 6);
  ctx.lineTo(w / 2, y - 1);
  ctx.lineTo(w / 2 + 5, y - 6);
  ctx.stroke();
}
