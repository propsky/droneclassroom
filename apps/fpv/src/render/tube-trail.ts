import { Color3, VertexBuffer, type Material, type Mesh, type Scene } from '@babylonjs/core';
import { add, cross, dot, length, scale, sub, vec3, type Vec3 } from '../math/vec3';
import { dynamicMesh, setDrawRange, uploadRange } from './bjs';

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
  readonly mesh: Mesh;
  private readonly positions: Float32Array;
  private readonly normals: Float32Array;
  private readonly colors: Float32Array;
  private readonly sides: number;
  private count = 0;
  private key = '';
  private prev: { p: Vec3; t: Vec3; n: Vec3 } | null = null;

  constructor(scene: Scene, name: string, private readonly profile: readonly ProfileVertex[], material: Material, private readonly maxPoints = 16_000) {
    const S = (this.sides = profile.length);
    this.positions = new Float32Array(maxPoints * S * 3);
    this.normals = new Float32Array(maxPoints * S * 3);
    this.colors = new Float32Array(maxPoints * S * 4).fill(1);
    // 所有環之間的索引一次排好（拓撲固定），之後只靠繪製範圍決定畫幾段；繞序已換成 Babylon 的正面
    const index = new Uint32Array((maxPoints - 1) * S * 6);
    for (let i = 1; i < maxPoints; i++) {
      for (let k = 0; k < S; k++) {
        const a0 = (i - 1) * S + k;
        const b0 = (i - 1) * S + ((k + 1) % S);
        index.set([a0, a0 + S, b0, b0, a0 + S, b0 + S], ((i - 1) * S + k) * 6);
      }
    }
    this.mesh = dynamicMesh(name, scene, maxPoints * S, index, { colors: true, normals: true });
    this.mesh.material = material;
    setDrawRange(this.mesh, 0);
  }

  /**
   * `n` points from `point(i)`, profile scaled by `size`; a new `key` (recording, colour, size)
   * rebuilds from scratch. `color(i, tag, out)` fills vertex colours (linear) when the material uses them.
   */
  update(n: number, point: (i: number) => Vec3, size: number, key: string,
    color?: (i: number, tag: number, out: Color3) => void, orient?: (i: number) => Vec3): void {
    n = Math.min(n, this.maxPoints);
    if (key !== this.key || n < this.count) {
      this.count = 0;
      this.prev = null;
      this.key = key;
    }
    const from = this.count;
    const c = new Color3(1, 1, 1);
    const S = this.sides;
    for (let i = from; i < n; i++) {
      const p = point(i);
      const ring = this.frame(p, orient?.(i));
      this.profile.forEach((v, k) => {
        const off = add(scale(ring.n, v.x * size), scale(ring.b, v.y * size));
        const nrm = add(scale(ring.n, v.nx), scale(ring.b, v.ny));
        color?.(i, v.tag, c);
        const o = (i * S + k) * 3;
        this.positions[o] = p.x + off.x;
        this.positions[o + 1] = p.y + off.y;
        this.positions[o + 2] = p.z + off.z;
        this.normals[o] = nrm.x;
        this.normals[o + 1] = nrm.y;
        this.normals[o + 2] = nrm.z;
        const oc = (i * S + k) * 4;
        this.colors[oc] = c.r;
        this.colors[oc + 1] = c.g;
        this.colors[oc + 2] = c.b;
      });
    }
    if (n > from) {
      uploadRange(this.mesh, VertexBuffer.PositionKind, this.positions, from * S * 3, n * S * 3);
      uploadRange(this.mesh, VertexBuffer.NormalKind, this.normals, from * S * 3, n * S * 3);
      uploadRange(this.mesh, VertexBuffer.ColorKind, this.colors, from * S * 4, n * S * 4);
    }
    if (n !== this.count || from === 0) setDrawRange(this.mesh, Math.max(0, n - 1) * S * 6);
    this.count = n;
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
