import { Mesh, MeshBuilder, TransformNode, type Material, type Scene } from '@babylonjs/core';
import { DEFAULT_DRONE } from '../config/drone';
import { DRONE_MASK, flat, lit } from './bjs';

/** 只有外部視角看得到機體；FPV 鏡頭看不到（原作的 DRONE_LAYER）。 */
export const DRONE_LAYER = DRONE_MASK;

const SPAN = DEFAULT_DRONE.wheelbaseMm / 1000;
const PROP_R = (DEFAULT_DRONE.propInch * 0.0254) / 2;
/** 馬達在 x、z 的偏移（對角軸距的一半 ÷ √2），軌跡和推力箭頭也用同一個數。 */
export const MOTOR_K = SPAN / 2 / Math.SQRT2;
/** 四顆馬達：右前、左前、右後、左後（+X 為右、−Z 為前）。 */
export const MOTORS = [[1, -1], [-1, -1], [1, 1], [-1, 1]] as const;
const MOTOR_TOP = 0.024; // 槳面高度（機身中心之上）

/** 一台機的網格：靜態部件已依材質合併（幾個 draw call），槳另外分開才能轉。 */
export interface DroneModel {
  root: TransformNode;
  /** 合併後的機身部件（各一種材質）。 */
  parts: Mesh[];
  /** 四支槳（含槳葉），繞機身 +Y 轉。 */
  props: TransformNode[];
  blades: Mesh[];
  /** 高轉速時的模糊盤。 */
  discs: Mesh[];
  /**
   * 依推力占比（0–1）轉槳：低速看得到槳葉，高速變成半透明模糊盤。dt 為秒。
   * CREAFLY：`each`＝四顆各自的占比（擬真模型；順序同 MOTORS），沒給就四顆都用 `share`。
   */
  spin(dt: number, share: number, each?: readonly number[]): void;
  setEnabled(on: boolean): void;
}

interface Palette { carbon: Material; accent: Material; metal: Material; camera: Material; lens: Material; battery: Material; label: Material; front: Material; rear: Material; tail: Material; navL: Material; navR: Material; disc: Material; discFront: Material }

let shared: Palette | null = null;
function palette(scene: Scene): Palette {
  if (shared && shared.carbon.getScene() === scene) return shared;
  const p: Palette = {
    carbon: lit(scene, 'drone-carbon', { color: '#1c1e22', roughness: 0.42 }),
    accent: lit(scene, 'drone-accent', { color: '#2a7de1', roughness: 0.45 }),
    metal: lit(scene, 'drone-metal', { color: '#c3c8cf', roughness: 0.32, metallic: 0.75 }),
    camera: lit(scene, 'drone-camera', { color: '#e53935', roughness: 0.5 }),
    lens: lit(scene, 'drone-lens', { color: '#08090b', roughness: 0.08 }),
    battery: lit(scene, 'drone-battery', { color: '#2b2f36', roughness: 0.6 }),
    label: lit(scene, 'drone-label', { color: '#f2c230', roughness: 0.5 }),
    front: lit(scene, 'drone-prop-front', { color: '#ff6f61', roughness: 0.35 }),
    rear: lit(scene, 'drone-prop-rear', { color: '#e3e6ea', roughness: 0.35 }),
    tail: flat(scene, 'drone-led-tail', '#7cff6b'),
    navL: flat(scene, 'drone-led-left', '#ff1744'),
    navR: flat(scene, 'drone-led-right', '#00e676'),
    disc: flat(scene, 'drone-disc', '#d0d4da', { alpha: 0.32, doubleSided: true, depthWrite: false }),
    discFront: flat(scene, 'drone-disc-front', '#ff8a80', { alpha: 0.4, doubleSided: true, depthWrite: false }),
  };
  shared = p;
  return p;
}

/**
 * 5 吋 X 型穿越機，機身座標：+Y 上、−Z 前（紅色鏡頭在前）。尺寸照 DEFAULT_DRONE（軸距、槳徑）。
 * 比原作的方塊機多了：碳纖上下板、銅柱、相機護架、鏡頭、電池與綁帶、金屬馬達鐘、三葉槳、
 * 前左紅／前右綠導航燈（與馬達軌跡同色），槳高速時變成模糊盤。
 */
export function buildDrone(scene: Scene, name = 'drone', mask = DRONE_LAYER): DroneModel {
  const pal = palette(scene);
  const root = new TransformNode(name, scene);
  const byMat = new Map<Material, Mesh[]>();
  const add = (m: Mesh, mat: Material, x = 0, y = 0, z = 0) => {
    m.position.set(x, y, z);
    const list = byMat.get(mat) ?? [];
    list.push(m);
    byMat.set(mat, list);
    return m;
  };
  const box = (w: number, h: number, d: number, mat: Material, x = 0, y = 0, z = 0) => add(MeshBuilder.CreateBox(`${name}-b`, { width: w, height: h, depth: d }, scene), mat, x, y, z);
  const cyl = (r: number, h: number, mat: Material, x = 0, y = 0, z = 0, seg = 16) => add(MeshBuilder.CreateCylinder(`${name}-c`, { diameter: 2 * r, height: h, tessellation: seg }, scene), mat, x, y, z);

  // 機架：下板（含四臂）、上板、四根銅柱、飛控堆疊
  box(0.05, 0.004, 0.11, pal.carbon, 0, -0.012, 0);
  for (const [sx, sz] of MOTORS) {
    const [x, z] = [sx * MOTOR_K, sz * MOTOR_K];
    const arm = box(0.02, 0.005, SPAN / 2 + 0.01, pal.carbon, x / 2, -0.012, z / 2);
    arm.rotation.y = Math.atan2(x, z);
  }
  box(0.046, 0.003, 0.1, pal.accent, 0, 0.014, 0.005);
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) cyl(0.0025, 0.026, pal.metal, sx * 0.018, 0.001, sz * 0.035, 8);
  box(0.032, 0.012, 0.032, pal.carbon, 0, 0.0, 0.01);
  // 相機護架與 FPV 鏡頭（紅色＝機頭）
  for (const sx of [1, -1]) box(0.003, 0.03, 0.032, pal.carbon, sx * 0.016, 0.003, -0.058);
  box(0.026, 0.022, 0.02, pal.camera, 0, 0.004, -0.062);
  const lens = cyl(0.0075, 0.012, pal.lens, 0, 0.004, -0.075, 16);
  lens.rotation.x = Math.PI / 2;
  // 電池與綁帶（上板上方）
  box(0.034, 0.03, 0.074, pal.battery, 0, 0.031, 0.012);
  box(0.0345, 0.006, 0.02, pal.label, 0, 0.031, 0.04);
  box(0.036, 0.032, 0.008, pal.carbon, 0, 0.031, -0.005);
  // 天線與尾燈
  const ant = cyl(0.0015, 0.05, pal.carbon, 0, 0.03, 0.06, 6);
  ant.rotation.x = -0.6;
  add(MeshBuilder.CreateSphere(`${name}-tail`, { diameter: 0.012, segments: 6 }, scene), pal.tail, 0, 0.012, 0.064);
  // 前臂導航燈：左紅右綠（和馬達軌跡同色）
  add(MeshBuilder.CreateSphere(`${name}-nav`, { diameter: 0.009, segments: 6 }, scene), pal.navL, -MOTOR_K * 0.7, -0.017, -MOTOR_K * 0.7);
  add(MeshBuilder.CreateSphere(`${name}-nav`, { diameter: 0.009, segments: 6 }, scene), pal.navR, MOTOR_K * 0.7, -0.017, -MOTOR_K * 0.7);

  // 馬達：定子底座＋金屬鐘＋槳帽
  for (const [sx, sz] of MOTORS) {
    const [x, z] = [sx * MOTOR_K, sz * MOTOR_K];
    cyl(0.0125, 0.006, pal.carbon, x, -0.007, z, 16);
    cyl(0.0135, 0.016, pal.metal, x, 0.006, z, 20);
    cyl(0.004, 0.008, pal.metal, x, MOTOR_TOP + 0.003, z, 8);
  }

  const parts: Mesh[] = [];
  for (const [mat, list] of byMat) {
    const merged = Mesh.MergeMeshes(list, true, true);
    if (!merged) continue;
    merged.name = `${name}-${mat.name}`;
    merged.material = mat;
    merged.parent = root;
    parts.push(merged);
  }

  // 槳：三葉，前槳紅、後槳白；各自一個節點繞 +Y 轉
  const props: TransformNode[] = [];
  const blades: Mesh[] = [];
  const discs: Mesh[] = [];
  MOTORS.forEach(([sx, sz], k) => {
    const node = new TransformNode(`${name}-prop${k}`, scene);
    node.parent = root;
    node.position.set(sx * MOTOR_K, MOTOR_TOP, sz * MOTOR_K);
    const front = sz < 0;
    const parts3: Mesh[] = [];
    for (let b = 0; b < 3; b++) {
      // 槳葉沿 +X，先繞自身長軸扭出槳距，再繞 Y 分到 0°／120°／240°（Babylon 旋轉順序：Z→X→Y）
      const th = (b * 2 * Math.PI) / 3;
      const blade = MeshBuilder.CreateBox(`${name}-blade`, { width: PROP_R * 0.92, height: 0.0018, depth: 0.012 }, scene);
      blade.rotation.set((sx * sz > 0 ? 1 : -1) * 0.22, th, 0);
      blade.position.set(PROP_R * 0.5 * Math.cos(th), 0, -PROP_R * 0.5 * Math.sin(th));
      blade.bakeCurrentTransformIntoVertices();
      parts3.push(blade);
    }
    const bladeMesh = Mesh.MergeMeshes(parts3, true, true)!;
    bladeMesh.name = `${name}-blades${k}`;
    bladeMesh.material = front ? pal.front : pal.rear;
    bladeMesh.parent = node;
    const disc = MeshBuilder.CreateDisc(`${name}-disc${k}`, { radius: PROP_R, tessellation: 32, sideOrientation: Mesh.DOUBLESIDE }, scene);
    disc.rotation.x = Math.PI / 2;
    disc.material = front ? pal.discFront : pal.disc;
    disc.parent = node;
    disc.position.y = 0.001;
    disc.setEnabled(false);
    props.push(node);
    blades.push(bladeMesh);
    discs.push(disc);
  });

  for (const m of [...parts, ...blades, ...discs]) {
    m.layerMask = mask;
    m.isPickable = false;
  }

  const angles = [0, 0, 0, 0];
  return {
    root,
    parts,
    props,
    blades,
    discs,
    spin(dt, share, each) {
      props.forEach((p, k) => {
        const sh = each?.[k] ?? share;
        const on = sh > 0.01;
        const rate = on ? 30 + 220 * Math.min(1, sh * 2.5) : 0; // rad/s，視覺用（真轉速會出現頻閃）
        angles[k] = (angles[k]! + rate * dt) % (Math.PI * 2);
        p.rotation.y = (k === 0 || k === 3 ? 1 : -1) * angles[k]!;
        const blur = on && sh > 0.06;
        discs[k]!.setEnabled(blur);
        blades[k]!.visibility = blur ? 0.35 : 1;
      });
    },
    setEnabled(on) {
      root.setEnabled(on);
    },
  };
}
