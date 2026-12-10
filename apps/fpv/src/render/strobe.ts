import { Matrix, Mesh, MeshBuilder, PBRMaterial, Quaternion, StandardMaterial, TransformNode, Vector3, type Material, type Scene } from '@babylonjs/core';
import type { FlightSample } from '../sim/sample';
import { flat } from './bjs';
import { buildDrone } from './drone-mesh';
import { PoseInstances } from './pose-instances';

const EVERY_MS = 200;
const MAX_MARKS = 600;
const DISC_RADIUS_M = 0.13; // × drone display scale, about the frame's half span
const AXIS_LENGTH_M = 0.3;
/** About a third of the craft's length (front prop tip to rear prop tip ≈ 0.28 m), × display scale. */
const CAMERA_LENGTH_M = 0.09;
export const CAMERA_COLOR = '#b36bff';
const GHOST_OPACITY = 0.3;

/** 單一網格包成 PoseInstances 吃的形狀。 */
function single(scene: Scene, mesh: Mesh): { root: TransformNode; meshes: Mesh[] } {
  const root = new TransformNode('shape', scene);
  mesh.parent = root;
  return { root, meshes: [mesh] };
}

/** 部件原本的顏色（sRGB hex），讓半透明的分身保留機身配色。 */
function colorOf(m: Material | null): string {
  if (m instanceof PBRMaterial) return m.albedoColor.toGammaSpace().toHexString();
  if (m instanceof StandardMaterial) return m.emissiveColor.toHexString();
  return '#cfd8dc';
}

/**
 * Attitude markers every 0.2 s, each with a white thrust-axis line and a purple camera line (where the
 * camera looked: the nose tilted up by the uptilt): a see-through copy of the craft, or (`lite`, for
 * slower machines) a light-grey disc in the craft's plane.
 */
export class StrobeView {
  readonly root: TransformNode;
  private readonly ghosts: PoseInstances;
  private readonly discs: PoseInstances;
  private readonly axes: PoseInstances;
  private readonly cams: PoseInstances;
  private readonly look = new Matrix();
  private readonly camM = new Matrix();
  private readonly m = new Matrix();
  private readonly q = new Quaternion();
  private readonly p = new Vector3();
  private readonly s = new Vector3();

  constructor(scene: Scene) {
    this.root = new TransformNode('strobe', scene);
    const model = buildDrone(scene, 'strobe-src');
    for (const d of model.discs) d.dispose();
    const ghostMats = new Map<string, Material>();
    this.ghosts = new PoseInstances(scene, 'strobe-ghost', { root: model.root, meshes: [...model.parts, ...model.blades] }, MAX_MARKS, (m) => {
      const hex = colorOf(m.material);
      let mat = ghostMats.get(hex);
      if (!mat) ghostMats.set(hex, (mat = flat(scene, `strobe-${hex}`, hex, { alpha: GHOST_OPACITY, doubleSided: true, depthWrite: false })));
      return mat;
    });
    const disc = MeshBuilder.CreateDisc('strobe-disc', { radius: DISC_RADIUS_M, tessellation: 32, sideOrientation: Mesh.DOUBLESIDE }, scene);
    disc.bakeTransformIntoVertices(Matrix.RotationX(Math.PI / 2));
    const discMat = flat(scene, 'strobe-disc', '#d8dce0', { alpha: 0.4, doubleSided: true, depthWrite: false });
    this.discs = new PoseInstances(scene, 'strobe-discs', single(scene, disc), MAX_MARKS, () => discMat);
    const line = (n: string, len: number, color: string) => {
      const c = MeshBuilder.CreateCylinder(n, { diameter: 0.008, height: len, tessellation: 6 }, scene);
      c.bakeTransformIntoVertices(Matrix.Translation(0, len / 2, 0));
      const mat = flat(scene, n, color);
      return new PoseInstances(scene, n, single(scene, c), MAX_MARKS, () => mat);
    };
    this.axes = line('strobe-axis', AXIS_LENGTH_M, '#ffffff'); // white thrust axis, like the thrust arrows
    this.cams = line('strobe-cam', CAMERA_LENGTH_M, CAMERA_COLOR); // purple: turned at each mark to where the camera looks
    for (const p of [this.ghosts, this.discs, this.axes, this.cams]) p.root.parent = this.root;
  }

  update(samples: readonly FlightSample[], visible: boolean, lite: boolean, scale: number, uptiltDeg: number): void {
    this.root.setEnabled(visible);
    if (!visible) return;
    const marker = lite ? this.discs : this.ghosts;
    this.ghosts.setVisible(!lite);
    this.discs.setVisible(lite);
    Matrix.RotationXToRef(((uptiltDeg - 90) * Math.PI) / 180, this.look); // body +Y → forward (−Z) tilted up by the uptilt
    let n = 0;
    let next = -Infinity;
    for (const smp of samples) {
      if (smp.t < next || n >= MAX_MARKS) continue;
      next = smp.t + EVERY_MS;
      const { pos, q } = smp.state;
      Matrix.ComposeToRef(this.s.setAll(scale), this.q.set(q.x, q.y, q.z, q.w), this.p.set(pos.x, pos.y, pos.z), this.m);
      marker.set(n, this.m);
      this.axes.set(n, this.m);
      this.look.multiplyToRef(this.m, this.camM); // Babylon 的列向量慣例：先 look（機身座標）再 pose
      this.cams.set(n, this.camM);
      n++;
    }
    marker.show(n);
    this.axes.show(n);
    this.cams.show(n);
  }
}
