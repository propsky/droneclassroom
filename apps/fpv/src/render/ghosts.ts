import { Mesh, MeshBuilder, Quaternion, TransformNode, Vector3, type Scene } from '@babylonjs/core';
import type { Ghost } from '../analysis/ghosts';
import { DRONE_MASK, flat } from './bjs';
import { buildDrone, type DroneModel } from './drone-mesh';
import { canvas, canvasTexture } from './textures';

const SLOTS = 9; // 0°…360° every 45°
const SPREAD_M = 0.45; // spacing per ghost in the time-spread mode, × drone scale

/** 永遠面向鏡頭、不被遮住的文字標籤（原作的 THREE.Sprite）。 */
function label(scene: Scene, text: string): Mesh {
  const [c, ctx] = canvas(128, 48);
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.strokeText(text, 64, 24);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, 64, 24);
  const tex = canvasTexture(scene, `ghost-label-${text}`, c, { mipmaps: false });
  tex.hasAlpha = true;
  const plane = MeshBuilder.CreatePlane(`ghost-label-${text}`, { width: 1, height: 1, sideOrientation: Mesh.DOUBLESIDE }, scene);
  const mat = flat(scene, `ghost-label-${text}`, '#ffffff', { depthWrite: false, depthTest: false, fog: false });
  mat.emissiveTexture = tex;
  mat.opacityTexture = tex;
  plane.material = mat;
  plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
  plane.layerMask = DRONE_MASK;
  plane.renderingGroupId = 1; // 畫在場景之後，永遠在最上面
  plane.isPickable = false;
  return plane;
}

/** Translucent copies of the craft at each 45° of the flip, posed from the recorded samples. */
export class GhostView {
  readonly root: TransformNode;
  private readonly bodies: DroneModel[] = [];
  private readonly labels: Mesh[] = [];

  constructor(scene: Scene) {
    this.root = new TransformNode('ghosts', scene);
    const material = flat(scene, 'ghost', '#cfd8dc', { alpha: 0.28, depthWrite: false });
    for (let i = 0; i < SLOTS; i++) {
      const body = buildDrone(scene, `ghost${i}`);
      for (const m of [...body.parts, ...body.blades]) m.material = material;
      for (const d of body.discs) d.dispose();
      body.root.rotationQuaternion = new Quaternion();
      body.root.parent = this.root;
      const tag = label(scene, `${i * 45}°`);
      tag.parent = this.root;
      this.bodies.push(body);
      this.labels.push(tag);
    }
  }

  /**
   * `spread`: offsets ghost k by k·spacing along `along` (a horizontal unit vector, normally the
   * flight direction) so an on-the-spot flip does not stack every pose in one place.
   */
  update(ghosts: readonly Ghost[], visible: boolean, spread: boolean, along: { x: number; z: number }, scale: number): void {
    for (let i = 0; i < SLOTS; i++) {
      const g = ghosts[i];
      const body = this.bodies[i]!;
      const tag = this.labels[i]!;
      const show = visible && !!g;
      body.root.setEnabled(show);
      tag.setEnabled(show);
      if (!g || !show) continue;
      const { pos, q } = g.sample.state;
      const shift = spread ? i * SPREAD_M * scale : 0;
      body.root.position.set(pos.x + along.x * shift, pos.y, pos.z + along.z * shift);
      body.root.rotationQuaternion!.set(q.x, q.y, q.z, q.w);
      body.root.scaling.setAll(scale);
      // Each label sits off its ghost's nose: poses 45° apart fan the labels out in a ring
      // (360° goes on an outer ring so it does not cover 0°). Spread mode: straight above.
      const nose = new Vector3(0, 0, -1).applyRotationQuaternion(body.root.rotationQuaternion!);
      const reach = (g.angle >= 360 ? 0.8 : 0.5) * scale;
      if (spread) tag.position.set(body.root.position.x, pos.y + 0.32 * scale, body.root.position.z);
      else tag.position.copyFrom(body.root.position).addInPlace(nose.scale(reach));
      tag.scaling.set(0.32 * scale, 0.12 * scale, 1);
    }
  }
}
