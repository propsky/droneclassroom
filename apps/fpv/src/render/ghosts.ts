import * as THREE from 'three';
import type { Ghost } from '../analysis/ghosts';
import { buildDrone, DRONE_LAYER } from './drone-mesh';

const SLOTS = 9; // 0°…360° every 45°
const SPREAD_M = 0.45; // spacing per ghost in the time-spread mode, × drone scale

function label(text: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 48;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.strokeText(text, 64, 24);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, 64, 24);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), depthTest: false }));
  sprite.scale.set(0.32, 0.12, 1);
  sprite.layers.set(DRONE_LAYER);
  return sprite;
}

/** Translucent copies of the craft at each 45° of the flip, posed from the recorded samples. */
export class GhostView {
  readonly group = new THREE.Group();
  private readonly bodies: THREE.Group[] = [];
  private readonly labels: THREE.Sprite[] = [];

  constructor() {
    const material = new THREE.MeshBasicMaterial({ color: '#cfd8dc', transparent: true, opacity: 0.28, depthWrite: false });
    for (let i = 0; i < SLOTS; i++) {
      const body = buildDrone();
      body.traverse((o) => {
        if (o instanceof THREE.Mesh) o.material = material;
      });
      const tag = label(`${i * 45}°`);
      this.bodies.push(body);
      this.labels.push(tag);
      this.group.add(body, tag);
    }
  }

  /**
   * `spread`: offsets ghost k by k·spacing along `along` (a horizontal unit vector, normally the
   * flight direction) so an on-the-spot flip does not stack every pose in one place.
   */
  update(ghosts: readonly Ghost[], visible: boolean, spread: boolean, along: THREE.Vector3, scale: number): void {
    for (let i = 0; i < SLOTS; i++) {
      const g = ghosts[i];
      const body = this.bodies[i]!;
      const tag = this.labels[i]!;
      body.visible = tag.visible = visible && !!g;
      if (!g || !visible) continue;
      const { pos, q } = g.sample.state;
      const shift = spread ? i * SPREAD_M * scale : 0;
      body.position.set(pos.x + along.x * shift, pos.y, pos.z + along.z * shift);
      body.quaternion.set(q.x, q.y, q.z, q.w);
      body.scale.setScalar(scale);
      // Each label sits off its ghost's nose: poses 45° apart fan the labels out in a ring
      // (360° goes on an outer ring so it does not cover 0°). Spread mode: straight above.
      const nose = new THREE.Vector3(0, 0, -1).applyQuaternion(body.quaternion);
      const reach = (g.angle >= 360 ? 0.8 : 0.5) * scale;
      if (spread) tag.position.set(body.position.x, pos.y + 0.32 * scale, body.position.z);
      else tag.position.copy(body.position).addScaledVector(nose, reach);
      tag.scale.set(0.32 * scale, 0.12 * scale, 1);
    }
  }
}
