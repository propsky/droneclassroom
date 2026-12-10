import * as THREE from 'three';
import { add, cross, dot, length, scale, sub, vec3, type Vec3 } from '../math/vec3';

const UP = vec3(0, 1, 0);
const unit = (v: Vec3) => scale(v, 1 / length(v));

/** One cross-section vertex in local units: (x, y) along the ring's (n, b) axes, its outward normal, and a tag for colouring. */
export interface ProfileVertex {
  x: number;
  y: number;
  nx: number;
  ny: number;
  tag: number;
}

/** A circle of `sides` vertices with smooth normals (tag = vertex index). */
export function circleProfile(sides: number): ProfileVertex[] {
  return Array.from({ length: sides }, (_, k) => {
    const a = (k / sides) * Math.PI * 2;
    return { x: Math.cos(a), y: Math.sin(a), nx: Math.cos(a), ny: Math.sin(a), tag: k };
  });
}

/**
 * A cross-section swept along a growing list of points, built incrementally: each new point adds
 * one ring and only that part is uploaded. The ring's n axis follows `orient(i)` when given (and not
 * along the path), otherwise it is carried over from the previous ring (parallel transport, no twist).
 * Repeat a vertex with a different normal or tag for a sharp edge.
 */
export class TubeTrail {
  readonly mesh: THREE.Mesh;
  private readonly positions: Float32Array;
  private readonly normals: Float32Array;
  private readonly colors: Float32Array;
  private readonly index: Uint32Array;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly sides: number;
  private count = 0;
  private key = '';
  private prev: { p: Vec3; t: Vec3; n: Vec3 } | null = null;

  constructor(private readonly profile: readonly ProfileVertex[], material: THREE.Material, private readonly maxPoints = 16_000) {
    this.sides = profile.length;
    this.positions = new Float32Array(maxPoints * this.sides * 3);
    this.normals = new Float32Array(maxPoints * this.sides * 3);
    this.colors = new Float32Array(maxPoints * this.sides * 3);
    this.index = new Uint32Array((maxPoints - 1) * this.sides * 6);
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(this.normals, 3));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.geometry.setIndex(new THREE.BufferAttribute(this.index, 1));
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
  }

  /**
   * `n` points from `point(i)`, profile scaled by `size`; a new `key` (recording, colour, size)
   * rebuilds from scratch. `color(i, tag, out)` fills vertex colours when the material uses them.
   */
  update(n: number, point: (i: number) => Vec3, size: number, key: string,
    color?: (i: number, tag: number, out: THREE.Color) => void, orient?: (i: number) => Vec3): void {
    n = Math.min(n, this.maxPoints);
    if (key !== this.key || n < this.count) {
      this.count = 0;
      this.prev = null;
      this.key = key;
    }
    const from = this.count;
    const c = new THREE.Color(1, 1, 1);
    const S = this.sides;
    for (let i = from; i < n; i++) {
      const p = point(i);
      const ring = this.frame(p, orient?.(i));
      this.profile.forEach((v, k) => {
        const off = add(scale(ring.n, v.x * size), scale(ring.b, v.y * size));
        const nrm = add(scale(ring.n, v.nx), scale(ring.b, v.ny));
        color?.(i, v.tag, c);
        const o = (i * S + k) * 3;
        this.positions.set([p.x + off.x, p.y + off.y, p.z + off.z], o);
        this.normals.set([nrm.x, nrm.y, nrm.z], o);
        this.colors.set([c.r, c.g, c.b], o);
        if (i > 0) {
          const a0 = (i - 1) * S + k;
          const b0 = (i - 1) * S + ((k + 1) % S);
          this.index.set([a0, b0, a0 + S, b0, b0 + S, a0 + S], ((i - 1) * S + k) * 6);
        }
      });
    }
    if (n > from) {
      for (const name of ['position', 'normal', 'color'] as const) {
        const attr = this.geometry.attributes[name] as THREE.BufferAttribute;
        attr.clearUpdateRanges();
        attr.addUpdateRange(from * S * 3, (n - from) * S * 3);
        attr.needsUpdate = true;
      }
      const idx = this.geometry.index!;
      idx.clearUpdateRanges();
      const start = Math.max(0, from - 1) * S * 6;
      idx.addUpdateRange(start, Math.max(0, n - 1) * S * 6 - start);
      idx.needsUpdate = true;
    }
    this.count = n;
    this.geometry.setDrawRange(0, Math.max(0, n - 1) * S * 6);
  }

  /** Tangent from the last point; n from `want` projected off the tangent, else carried over. */
  private frame(p: Vec3, want?: Vec3): { n: Vec3; b: Vec3 } {
    const step = this.prev ? sub(p, this.prev.p) : vec3();
    const t = length(step) > 1e-5 ? unit(step) : this.prev?.t ?? UP; // hovering: keep the last direction
    const fallback = () => cross(t, Math.abs(t.y) < 0.9 ? UP : vec3(1, 0, 0));
    const projected = want ? sub(want, scale(t, dot(want, t))) : null;
    let n = projected && length(projected) > 0.2 ? projected // nose along the path: keep the last orientation
      : this.prev ? sub(this.prev.n, scale(t, dot(this.prev.n, t))) : fallback();
    if (length(n) < 1e-6) n = fallback();
    n = unit(n);
    this.prev = { p, t, n };
    return { n, b: cross(t, n) };
  }
}
