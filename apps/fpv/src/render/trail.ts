import { Color3, Matrix, Mesh, MeshBuilder, TransformNode, type Scene } from '@babylonjs/core';
import { DEFAULT_DRONE } from '../config/drone';
import { rotate } from '../math/quat';
import { vec3 } from '../math/vec3';
import type { FlightSample } from '../sim/sample';
import { DRONE_MASK, flat, lit } from './bjs';
import { trailColor, type TrailColorBy } from './trail-color';
import { TubeTrail, type ProfileVertex } from './tube-trail';

export { PHASE_COLOR } from './trail-color';

const SIZE_M = 0.035; // apex distance from the path, × drone display scale
const NOSE = Color3.FromHexString('#0091ea').toLinearSpace(); // blue between the free-flight light blue and the entry-phase deep blue
const TIP_SHARE = 0.2; // of each long side, from the apex
const [NOSE_TAG, BODY_TAG] = [0, 1];

/**
 * Isosceles-triangle cross-section with its apex toward the craft's nose: only the tip of each long
 * side (TIP_SHARE) is bright blue, so the nose angle reads clearly; the rest takes the trail colour.
 * Vertices repeat at corners for sharp edges.
 */
function arrowProfile(): ProfileVertex[] {
  const apex = { x: 1, y: 0 };
  const corner = { x: -0.4, y: 0.55 };
  const mid = { x: apex.x + (corner.x - apex.x) * TIP_SHARE, y: corner.y * TIP_SHARE };
  const side = Math.hypot(0.55, 1.4);
  const left = { nx: 0.55 / side, ny: 1.4 / side };
  const right = { nx: left.nx, ny: -left.ny };
  const base = { nx: -1, ny: 0 };
  return [
    { ...apex, ...left, tag: NOSE_TAG }, { ...mid, ...left, tag: NOSE_TAG }, { ...mid, ...left, tag: BODY_TAG }, { ...corner, ...left, tag: BODY_TAG },
    { ...corner, ...base, tag: BODY_TAG }, { x: corner.x, y: -corner.y, ...base, tag: BODY_TAG },
    { x: corner.x, y: -corner.y, ...right, tag: BODY_TAG }, { x: mid.x, y: -mid.y, ...right, tag: BODY_TAG }, { x: mid.x, y: -mid.y, ...right, tag: NOSE_TAG }, { ...apex, ...right, tag: NOSE_TAG },
  ];
}
const MARKER_RADIUS_M = 0.12;

/** Flat, see-through disc marking the start (green) or end (red); it never hides the craft. */
function marker(scene: Scene, name: string, color: string): Mesh {
  const m = MeshBuilder.CreateDisc(name, { radius: MARKER_RADIUS_M, tessellation: 32, sideOrientation: Mesh.DOUBLESIDE }, scene);
  m.bakeTransformIntoVertices(Matrix.RotationX(Math.PI / 2)); // Babylon 的圓盤在 XY 平面，轉成水平
  m.material = flat(scene, name, color, { alpha: 0.55, doubleSided: true, depthWrite: false });
  m.layerMask = DRONE_MASK;
  return m;
}

/**
 * Centre of the flight path as a triangular prism pointing at the craft's nose (bright blue tip, rest
 * coloured by the chosen variable) plus start/end discs, so the heading shows without arrows.
 */
export class TrailView {
  readonly root: TransformNode;
  private readonly pipe: TubeTrail;
  private readonly start: Mesh;
  private readonly end: Mesh;
  private first: FlightSample | null = null;
  private generation = 0;

  constructor(scene: Scene) {
    this.root = new TransformNode('trail', scene);
    const mat = lit(scene, 'trail', { roughness: 0.6 });
    this.pipe = new TubeTrail(scene, 'trail-pipe', arrowProfile(), mat);
    this.pipe.mesh.layerMask = DRONE_MASK;
    this.start = marker(scene, 'trail-start', '#66bb6a');
    this.end = marker(scene, 'trail-end', '#ef5350');
    for (const m of [this.pipe.mesh, this.start, this.end]) m.parent = this.root;
  }

  update(samples: readonly FlightSample[], ended: boolean, scale: number, colorBy: TrailColorBy): void {
    if (samples[0] !== this.first) this.generation++; // a different recording: rebuild
    this.first = samples[0] ?? null;
    this.pipe.update(samples.length, (i) => samples[i]!.state.pos, SIZE_M * scale, `${this.generation}:${colorBy}:${scale}`,
      (i, tag, out) => (tag === NOSE_TAG ? out.copyFrom(NOSE) : trailColor(samples[i]!, colorBy, DEFAULT_DRONE, out)),
      (i) => rotate(samples[i]!.state.q, vec3(0, 0, -1)));
    const a = samples[0];
    const b = samples[samples.length - 1];
    this.start.setEnabled(!!a);
    this.end.setEnabled(ended && !!b);
    if (a) this.start.position.set(a.state.pos.x, a.state.pos.y, a.state.pos.z);
    if (b) this.end.position.set(b.state.pos.x, b.state.pos.y, b.state.pos.z);
    this.start.scaling.setAll(scale);
    this.end.scaling.setAll(scale);
  }
}
