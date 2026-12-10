/**
 * CREAFLY：V2 畫面層改用 Babylon.js（原作是 Three.js）。這裡是各畫面模組共用的小工具：
 * 圖層遮罩、顏色、材質、純資料幾何（不依賴引擎，測試可直接驗）與轉成 Babylon 網格。
 *
 * 座標系：場景開 useRightHandedSystem，和原作 Three.js 一樣是右手系、機頭朝 −Z、+Y 向上，
 * 所以物理層的位置與四元數可以直接套用，不用換算。
 */
import {
  Color3,
  ImageProcessingConfiguration,
  Material,
  Mesh,
  PBRMaterial,
  Scene,
  StandardMaterial,
  SubMesh,
  VertexBuffer,
  VertexData,
  type BaseTexture,
} from '@babylonjs/core';

/** 外部視角才看得到的物件（無人機本體、軌跡、分析圖層）；FPV 鏡頭看不到。對應原作的 DRONE_LAYER。 */
export const DRONE_MASK = 0x10000000;
/** 一般場景物件（兩個鏡頭都看得到），Babylon 預設值。 */
export const WORLD_MASK = 0x0fffffff;

/** '#rrggbb' → sRGB 顏色（未經線性轉換：給不打光的材質，畫出來就是這個顏色）。 */
export const srgb = (hex: string): Color3 => Color3.FromHexString(hex);
/** '#rrggbb' → 線性顏色（給 PBR 打光材質，和原作 Three.js 的色彩管理一致）。 */
export const linear = (hex: string): Color3 => Color3.FromHexString(hex).toLinearSpace();

/** HSL（0–1）→ sRGB 顏色，與 Three.js Color.setHSL 相同公式。 */
export function hsl(h: number, s: number, l: number): Color3 {
  const hue = (p: number, q: number, t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * 6 * (2 / 3 - t);
    return p;
  };
  h = ((h % 1) + 1) % 1;
  if (s === 0) return new Color3(l, l, l);
  const q = l <= 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return new Color3(hue(p, q, h + 1 / 3), hue(p, q, h), hue(p, q, h - 1 / 3));
}

/** sRGB → HSL（0–1）。 */
export function toHsl(c: Color3): { h: number; s: number; l: number } {
  const max = Math.max(c.r, c.g, c.b);
  const min = Math.min(c.r, c.g, c.b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6 : 0);
  else if (max === c.g) h = (c.b - c.r) / d + 2;
  else h = (c.r - c.g) / d + 4;
  return { h: h / 6, s, l };
}

// ---------------------------------------------------------------------------------------------
// 材質

/** 不套色調映射的影像處理設定：不打光的標記、軌跡等顏色要和介面圖例完全一樣。 */
let rawImaging: ImageProcessingConfiguration | null = null;
function raw(): ImageProcessingConfiguration {
  if (!rawImaging) {
    rawImaging = new ImageProcessingConfiguration();
    rawImaging.isEnabled = false;
  }
  return rawImaging;
}

export interface LitOptions {
  color?: string; // sRGB hex
  roughness?: number;
  metallic?: number;
  map?: BaseTexture | null;
  vertexColors?: boolean;
  doubleSided?: boolean;
  emissive?: string;
  emissiveIntensity?: number;
  alpha?: number;
}

/** 打光材質（PBR，金屬度 0、偏粗糙）：場地、樹、機身。取代原作的 MeshLambertMaterial，多了環境光反射。 */
export function lit(scene: Scene, name: string, o: LitOptions = {}): PBRMaterial {
  const m = new PBRMaterial(name, scene);
  m.albedoColor = o.color ? linear(o.color) : Color3.White();
  m.metallic = o.metallic ?? 0;
  m.roughness = o.roughness ?? 0.85;
  if (o.map) m.albedoTexture = o.map;
  if (o.doubleSided) {
    m.backFaceCulling = false;
    m.twoSidedLighting = true;
  }
  if (o.emissive) {
    m.emissiveColor = linear(o.emissive);
    m.emissiveIntensity = o.emissiveIntensity ?? 1;
  }
  if (o.alpha !== undefined && o.alpha < 1) {
    m.alpha = o.alpha;
    m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  }
  m.maxSimultaneousLights = 8;
  return m;
}

export interface FlatOptions {
  alpha?: number;
  doubleSided?: boolean;
  depthWrite?: boolean;
  depthTest?: boolean;
  vertexColors?: boolean;
  fog?: boolean;
}

/** 不打光、顏色固定的材質（原作的 MeshBasicMaterial）：燈具、標記、軌跡、Ghost。 */
export function flat(scene: Scene, name: string, color: string, o: FlatOptions = {}): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.disableLighting = true;
  m.emissiveColor = srgb(color);
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.imageProcessingConfiguration = raw();
  if (o.alpha !== undefined && o.alpha < 1) m.alpha = o.alpha;
  if (o.doubleSided) m.backFaceCulling = false;
  if (o.depthWrite === false) m.disableDepthWrite = true;
  if (o.depthTest === false) m.depthFunction = 519; // ALWAYS
  if (o.fog === false) m.fogEnabled = false;
  return m;
}

/** 頂點色、不打光的線段材質。 */
export function lineMaterial(scene: Scene, name: string, color = '#ffffff'): StandardMaterial {
  const m = flat(scene, name, color, { fog: false });
  m.fillMode = Material.LineListDrawMode;
  return m;
}

// ---------------------------------------------------------------------------------------------
// 純資料幾何：和引擎無關，方便單元測試直接驗位置；`toMesh` 才建成 Babylon 網格。

/** 一份三角網格資料。colors 為 RGBA（線性或 sRGB 由使用者決定）；groups 對應多材質。 */
export interface Geo {
  positions: number[];
  normals?: number[];
  uvs?: number[];
  colors?: number[];
  indices: number[];
  groups?: { start: number; count: number; materialIndex: number }[];
}

/** 三角形 (a, b, c) 的法向量，右手（逆時針為正面），和 Three.js computeVertexNormals 同一慣例。 */
function faceNormal(p: number[], a: number, b: number, c: number): [number, number, number] {
  const [ax, ay, az] = [p[a * 3]!, p[a * 3 + 1]!, p[a * 3 + 2]!];
  const [ux, uy, uz] = [p[b * 3]! - ax, p[b * 3 + 1]! - ay, p[b * 3 + 2]! - az];
  const [vx, vy, vz] = [p[c * 3]! - ax, p[c * 3 + 1]! - ay, p[c * 3 + 2]! - az];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

/** 平滑頂點法向量（面法向量加總後正規化）。 */
export function computeNormals(g: Geo): Geo {
  const n = new Array<number>(g.positions.length).fill(0);
  for (let i = 0; i < g.indices.length; i += 3) {
    const [a, b, c] = [g.indices[i]!, g.indices[i + 1]!, g.indices[i + 2]!];
    const f = faceNormal(g.positions, a, b, c);
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) n[v * 3 + k] = n[v * 3 + k]! + f[k]!;
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) || 1;
    n[i]! /= l;
    n[i + 1]! /= l;
    n[i + 2]! /= l;
  }
  g.normals = n;
  return g;
}

/** 拆成不共用頂點、每面一個法向量（low-poly 平面著色）。 */
export function flatShaded(g: Geo): Geo {
  const out: Geo = { positions: [], normals: [], indices: [], ...(g.colors && { colors: [] }), ...(g.uvs && { uvs: [] }) };
  for (let i = 0; i < g.indices.length; i += 3) {
    const tri = [g.indices[i]!, g.indices[i + 1]!, g.indices[i + 2]!];
    const f = faceNormal(g.positions, tri[0]!, tri[1]!, tri[2]!);
    const l = Math.hypot(...f) || 1;
    for (const v of tri) {
      out.indices.push(out.positions.length / 3);
      out.positions.push(g.positions[v * 3]!, g.positions[v * 3 + 1]!, g.positions[v * 3 + 2]!);
      out.normals!.push(f[0] / l, f[1] / l, f[2] / l);
      if (g.colors) out.colors!.push(g.colors[v * 4]!, g.colors[v * 4 + 1]!, g.colors[v * 4 + 2]!, g.colors[v * 4 + 3]!);
      if (g.uvs) out.uvs!.push(g.uvs[v * 2]!, g.uvs[v * 2 + 1]!);
    }
  }
  return out;
}

/** 大陣列不能用 push(...src)（會超過呼叫堆疊上限）。 */
function append(dst: number[], src: readonly number[]): void {
  for (let i = 0; i < src.length; i++) dst.push(src[i]!);
}

/** 依序接起多份幾何；`groups` 為真時每份各成一組（多材質）。 */
export function merge(parts: readonly Geo[], groups = false): Geo {
  const out: Geo = { positions: [], indices: [] };
  // 只要有一份帶某屬性就全部都帶：缺的補預設值（UV 0、顏色白、法向量重算）
  const hasN = parts.some((p) => p.normals);
  const hasUv = parts.some((p) => p.uvs);
  const hasC = parts.some((p) => p.colors);
  if (hasN) out.normals = [];
  if (hasUv) out.uvs = [];
  if (hasC) out.colors = [];
  if (groups) out.groups = [];
  parts.forEach((p, k) => {
    const base = out.positions.length / 3;
    const start = out.indices.length;
    const n = p.positions.length / 3;
    append(out.positions, p.positions);
    if (hasN) append(out.normals!, p.normals ?? computeNormals(cloneGeo(p)).normals!);
    if (hasUv) append(out.uvs!, p.uvs ?? new Array<number>(n * 2).fill(0));
    if (hasC) append(out.colors!, p.colors ?? new Array<number>(n * 4).fill(1));
    for (const i of p.indices) out.indices.push(base + i);
    if (groups) out.groups!.push({ start, count: p.indices.length, materialIndex: k });
  });
  return out;
}

/** 對每個頂點位置套用函式（法向量不變；變形後請重算）。 */
export function mapPositions(g: Geo, f: (x: number, y: number, z: number) => [number, number, number]): Geo {
  for (let i = 0; i < g.positions.length; i += 3) {
    const [x, y, z] = f(g.positions[i]!, g.positions[i + 1]!, g.positions[i + 2]!);
    g.positions[i] = x;
    g.positions[i + 1] = y;
    g.positions[i + 2] = z;
  }
  return g;
}

/** 整份幾何上同一個 RGBA 顏色。 */
export function paint(g: Geo, r: number, gr: number, b: number, a = 1): Geo {
  g.colors = [];
  for (let i = 0; i < g.positions.length / 3; i++) g.colors.push(r, gr, b, a);
  return g;
}

export function cloneGeo(g: Geo): Geo {
  return {
    positions: [...g.positions],
    indices: [...g.indices],
    ...(g.normals && { normals: [...g.normals] }),
    ...(g.uvs && { uvs: [...g.uvs] }),
    ...(g.colors && { colors: [...g.colors] }),
    ...(g.groups && { groups: g.groups.map((x) => ({ ...x })) }),
  };
}

/**
 * 從 Babylon 的 VertexData 產生器取幾何，並把每個三角形的繞序統一成右手正面朝外
 * （以產生器給的頂點法向量判斷），之後 computeNormals / flatShaded 就不會內外顛倒。
 */
export function fromVertexData(v: VertexData): Geo {
  const positions = Array.from(v.positions ?? []);
  const normals = v.normals ? Array.from(v.normals) : undefined;
  const indices = Array.from(v.indices ?? []);
  if (normals) orientToNormals(positions, normals, indices);
  return { positions, indices, ...(normals && { normals }), ...(v.uvs && { uvs: Array.from(v.uvs) }) };
}

/** 把每個三角形的繞序改成和它的頂點法向量同側（右手正面）。 */
export function orientToNormals(positions: readonly number[], normals: readonly number[], indices: number[]): void {
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
    const f = faceNormal(positions as number[], a, b, c);
    const avg = [0, 1, 2].map((k) => normals[a * 3 + k]! + normals[b * 3 + k]! + normals[c * 3 + k]!);
    if (f[0] * avg[0]! + f[1] * avg[1]! + f[2] * avg[2]! < 0) {
      indices[i + 1] = c;
      indices[i + 2] = b;
    }
  }
}

/** 水平四邊形（中心在原點、y = 0），u 沿 +X、v = 1 在 −Z（畫布上方 = 世界 −Z，和原作相同）。 */
export function groundQuad(w: number, d: number, segments = 1): Geo {
  const g: Geo = { positions: [], normals: [], uvs: [], indices: [] };
  for (let j = 0; j <= segments; j++) {
    for (let i = 0; i <= segments; i++) {
      const [u, v] = [i / segments, j / segments];
      g.positions.push((u - 0.5) * w, 0, (0.5 - v) * d);
      g.normals!.push(0, 1, 0);
      g.uvs!.push(u, v);
    }
  }
  const row = segments + 1;
  for (let j = 0; j < segments; j++) {
    for (let i = 0; i < segments; i++) {
      const a = j * row + i;
      g.indices.push(a, a + 1, a + row + 1, a, a + row + 1, a + row);
    }
  }
  return g;
}

/** 直立四邊形（XY 平面、法向量 +Z），v = 1 在上方。 */
export function wallQuad(w: number, h: number): Geo {
  return {
    positions: [-w / 2, -h / 2, 0, w / 2, -h / 2, 0, w / 2, h / 2, 0, -w / 2, h / 2, 0],
    normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
    uvs: [0, 0, 1, 0, 1, 1, 0, 1],
    indices: [0, 1, 2, 0, 2, 3],
  };
}

/** 幾何 → Babylon 網格。Babylon 內部預設把順時針當正面，這裡把右手繞序反過來交給它。 */
export function toMesh(name: string, g: Geo, scene: Scene, opts: { updatable?: boolean; keepWinding?: boolean } = {}): Mesh {
  const mesh = new Mesh(name, scene);
  const v = new VertexData();
  v.positions = g.positions;
  const normals = g.normals ?? computeNormals({ ...g }).normals!;
  const indices = g.indices.slice();
  // 手寫幾何的繞序以法向量為準；葉片卡這類「兩面同一個法向量」的幾何要保留原本繞序（keepWinding）
  if (g.normals && !opts.keepWinding) orientToNormals(g.positions, g.normals, indices);
  v.indices = flipWinding(indices);
  v.normals = normals;
  if (g.uvs) v.uvs = g.uvs;
  if (g.colors) v.colors = g.colors;
  v.applyToMesh(mesh, opts.updatable ?? false);
  if (g.groups && g.groups.length > 1) {
    mesh.subMeshes = [];
    const verts = g.positions.length / 3;
    for (const grp of g.groups) new SubMesh(grp.materialIndex, 0, verts, grp.start, grp.count, mesh);
  }
  return mesh;
}

export function flipWinding(indices: readonly number[]): number[] {
  const out = indices.slice();
  for (let i = 0; i < out.length; i += 3) [out[i + 1], out[i + 2]] = [out[i + 2]!, out[i + 1]!];
  return out;
}

/** 只畫前 `indexCount` 個索引（Three.js setDrawRange 的對應）。 */
export function setDrawRange(mesh: Mesh, indexCount: number): void {
  const total = mesh.getTotalVertices();
  mesh.releaseSubMeshes();
  new SubMesh(0, 0, total, 0, Math.max(0, indexCount), mesh);
}

/** 預先配置好的可更新頂點緩衝（軌跡、線段），之後只上傳變動的區段。 */
export function dynamicMesh(name: string, scene: Scene, verts: number, indices: Uint32Array | number[], kinds: { colors?: boolean; normals?: boolean }): Mesh {
  const mesh = new Mesh(name, scene);
  const v = new VertexData();
  v.positions = new Float32Array(verts * 3);
  if (kinds.normals) v.normals = new Float32Array(verts * 3);
  if (kinds.colors) v.colors = new Float32Array(verts * 4).fill(1);
  v.indices = indices;
  v.applyToMesh(mesh, true);
  mesh.alwaysSelectAsActiveMesh = true; // 不做視錐剔除（原作 frustumCulled = false）
  mesh.doNotSyncBoundingInfo = true;
  return mesh;
}

/** 上傳某個頂點屬性的一段（單位：該屬性的元素數，例如 position 的 float 個數）。 */
export function uploadRange(mesh: Mesh, kind: string, data: Float32Array, from: number, to: number): void {
  if (to <= from) return;
  const vb = mesh.getVertexBuffer(kind);
  vb?.updateDirectly(data.subarray(from, to), from);
}

export { VertexBuffer };
