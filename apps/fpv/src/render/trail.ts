import * as THREE from 'three';
import { DEFAULT_DRONE } from '../config/drone';
import { rotate } from '../math/quat';
import { vec3 } from '../math/vec3';
import type { FlightSample } from '../sim/sample';
import { DRONE_LAYER } from './drone-mesh';
import { trailColor, type TrailColorBy } from './trail-color';
import { TubeTrail, type ProfileVertex } from './tube-trail';

export { PHASE_COLOR } from './trail-color';

const SIZE_M = 0.035; // apex distance from the path, × drone display scale
const NOSE = new THREE.Color('#0091ea'); // blue between the free-flight light blue and the entry-phase deep blue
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
function marker(color: string): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CircleGeometry(MARKER_RADIUS_M, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; // lies flat
  m.layers.set(DRONE_LAYER);
  return m;
}

/**
 * Centre of the flight path as a triangular prism pointing at the craft's nose (bright blue tip, rest
 * coloured by the chosen variable) plus start/end discs, so the heading shows without arrows.
 */
export class TrailView {
  readonly group = new THREE.Group();
  private readonly pipe = new TubeTrail(arrowProfile(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  private readonly start = marker('#66bb6a');
  private readonly end = marker('#ef5350');
  private first: FlightSample | null = null;
  private generation = 0;

  constructor() {
    this.pipe.mesh.layers.set(DRONE_LAYER);
    this.group.add(this.pipe.mesh, this.start, this.end);
  }

  update(samples: readonly FlightSample[], ended: boolean, scale: number, colorBy: TrailColorBy): void {
    if (samples[0] !== this.first) this.generation++; // a different recording: rebuild
    this.first = samples[0] ?? null;
    this.pipe.update(samples.length, (i) => samples[i]!.state.pos, SIZE_M * scale, `${this.generation}:${colorBy}:${scale}`,
      (i, tag, out) => (tag === NOSE_TAG ? out.copy(NOSE) : trailColor(samples[i]!, colorBy, DEFAULT_DRONE, out)),
      (i) => rotate(samples[i]!.state.q, vec3(0, 0, -1)));
    const a = samples[0];
    const b = samples[samples.length - 1];
    this.start.visible = !!a;
    this.end.visible = ended && !!b;
    if (a) this.start.position.set(a.state.pos.x, a.state.pos.y, a.state.pos.z);
    if (b) this.end.position.set(b.state.pos.x, b.state.pos.y, b.state.pos.z);
    this.start.scale.setScalar(scale);
    this.end.scale.setScalar(scale);
  }
}
