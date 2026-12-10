import { DynamicTexture, Texture, type Scene } from '@babylonjs/core';

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  return [c, ctx];
}

export interface CanvasTexOptions {
  repeat?: [number, number];
  nearest?: boolean;
  clampU?: boolean;
  mipmaps?: boolean;
}

/** 畫布 → 貼圖（sRGB；畫布上方 = 貼圖 v = 1，和原作 Three.js CanvasTexture 相同）。 */
export function canvasTexture(scene: Scene, name: string, c: HTMLCanvasElement, o: CanvasTexOptions = {}): DynamicTexture {
  const tex = new DynamicTexture(name, c, scene, o.mipmaps ?? true, o.nearest ? Texture.NEAREST_SAMPLINGMODE : Texture.TRILINEAR_SAMPLINGMODE);
  tex.update(true);
  tex.anisotropicFilteringLevel = 8;
  tex.wrapU = o.clampU ? Texture.CLAMP_ADDRESSMODE : Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  if (o.repeat) {
    tex.uScale = o.repeat[0];
    tex.vScale = o.repeat[1];
  }
  return tex;
}

/** Wall B: grey/white horizontal stripes, one stripe per metre. */
export function stripeTexture(scene: Scene, heightM: number): DynamicTexture {
  const [c, ctx] = canvas(4, 2);
  ctx.fillStyle = '#e9e9e6';
  ctx.fillRect(0, 0, 4, 1);
  ctx.fillStyle = '#9a9da0';
  ctx.fillRect(0, 1, 4, 1);
  return canvasTexture(scene, 'stripes', c, { repeat: [1, heightM / 2], nearest: true, mipmaps: false }); // one period = 2 m
}

/** Gym floor: wood tone, 5 m grid and simple court lines. Canvas x → world X, canvas y → world Z. */
export function floorTexture(scene: Scene, widthM: number, depthM: number, gridM: number): DynamicTexture {
  const ppm = 40;
  const [c, ctx] = canvas(widthM * ppm, depthM * ppm);
  ctx.fillStyle = '#b88a57';
  ctx.fillRect(0, 0, c.width, c.height);
  for (let x = 0; x < c.width; x += 0.25 * ppm) {
    ctx.fillStyle = (x / (0.25 * ppm)) % 2 ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.03)';
    ctx.fillRect(x, 0, 0.25 * ppm, c.height);
  }
  ctx.strokeStyle = 'rgba(60,40,20,0.45)';
  ctx.lineWidth = 3;
  for (let m = gridM; m < widthM; m += gridM) line(ctx, m * ppm, 0, m * ppm, c.height);
  for (let m = gridM; m < depthM; m += gridM) line(ctx, 0, m * ppm, c.width, m * ppm);
  ctx.strokeStyle = '#f4f1ea';
  ctx.lineWidth = 6;
  const inset = 4 * ppm;
  ctx.strokeRect(inset, inset, c.width - 2 * inset, c.height - 2 * inset);
  line(ctx, inset, c.height / 2, c.width - inset, c.height / 2);
  ctx.beginPath();
  ctx.arc(c.width / 2, c.height / 2, 4 * ppm, 0, Math.PI * 2);
  ctx.stroke();
  for (const end of [inset, c.height - inset]) {
    const dir = end === inset ? 1 : -1;
    ctx.strokeRect(c.width / 2 - 3 * ppm, Math.min(end, end + dir * 6 * ppm), 6 * ppm, 6 * ppm);
  }
  return canvasTexture(scene, 'gym-floor', c);
}

function line(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

/** Takeoff pad: dark square, white border, arrow pointing to canvas top (= world −Z, forward). */
export function padTexture(scene: Scene): DynamicTexture {
  const [c, ctx] = canvas(256, 256);
  ctx.fillStyle = '#2b2f36';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 236, 236);
  ctx.fillStyle = '#ffd23f';
  ctx.beginPath();
  ctx.moveTo(128, 30);
  ctx.lineTo(200, 120);
  ctx.lineTo(152, 120);
  ctx.lineTo(152, 220);
  ctx.lineTo(104, 220);
  ctx.lineTo(104, 120);
  ctx.lineTo(56, 120);
  ctx.closePath();
  ctx.fill();
  return canvasTexture(scene, 'pad', c);
}

/** Tileable grass noise; deterministic so screenshots are repeatable. */
export function grassTexture(scene: Scene, repeat: number): DynamicTexture {
  const [c, ctx] = canvas(128, 128);
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  ctx.fillStyle = '#5d8a3a';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1400; i++) {
    const g = 110 + Math.floor(rand() * 60);
    ctx.fillStyle = `rgba(${g - 50},${g},${g - 80},0.5)`;
    ctx.fillRect(Math.floor(rand() * 128), Math.floor(rand() * 128), 2, 2);
  }
  return canvasTexture(scene, 'grass-drawn', c, { repeat: [repeat, repeat] });
}
