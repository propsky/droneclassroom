// 風向袋：起飛墊旁邊一根桿子掛一個橘白風向袋，有風才出現。
// 袋口朝風來的方向、尾巴往下風飄；風越大越平，陣風時跟著擺。只讀 core 的風，不影響物理。
import {
  Color3,
  MeshBuilder,
  StandardMaterial,
  TransformNode,
  type Mesh,
  type Scene,
} from '@babylonjs/core';
import { flags } from '../core/droneState';
import { RealFlight } from '../core/realFlight';
import { RealOptions } from '../core/realOptions';

/** 桿子位置：起飛墊右前方，跟拍鏡頭從後面看得到、不會擋在飛機前面 */
const POLE = { x: 4.5, z: -2.5 };
const POLE_H = 2.4;

export class WindsockVisual {
  private readonly root: TransformNode;
  private readonly pivot: TransformNode;
  private readonly sock: Mesh;
  private yaw = 0;
  private droop = 1.3;

  constructor(scene: Scene) {
    this.root = new TransformNode('windsock', scene);
    this.root.position.set(POLE.x, 0, POLE.z);

    const poleMat = new StandardMaterial('windsockPoleMat', scene);
    poleMat.diffuseColor = new Color3(0.82, 0.85, 0.9);
    const pole = MeshBuilder.CreateCylinder('windsockPole', { height: POLE_H, diameter: 0.07, tessellation: 12 }, scene);
    pole.position.y = POLE_H / 2;
    pole.material = poleMat;
    pole.parent = this.root;
    pole.isPickable = false;

    this.pivot = new TransformNode('windsockPivot', scene);
    this.pivot.parent = this.root;
    this.pivot.position.y = POLE_H - 0.08;

    // 圓錐沿本地 +Z：寬口在桿子、尖端往下風
    const sockMat = new StandardMaterial('windsockMat', scene);
    sockMat.diffuseColor = new Color3(1, 0.42, 0.1);
    sockMat.emissiveColor = new Color3(0.25, 0.08, 0);
    sockMat.backFaceCulling = false;
    this.sock = MeshBuilder.CreateCylinder(
      'windsockSock',
      { height: 1.1, diameterTop: 0.12, diameterBottom: 0.36, tessellation: 18, cap: 0 },
      scene,
    );
    this.sock.rotation.x = Math.PI / 2;
    this.sock.position.z = 0.55;
    this.sock.material = sockMat;
    this.sock.parent = this.pivot;
    this.sock.isPickable = false;

    this.root.setEnabled(false);
    scene.onBeforeRenderObservable.add(() => this.update(scene.getEngine().getDeltaTime()));
  }

  private update(dtMs: number): void {
    const on = flags.physics === 'real' && RealOptions.wind() !== null;
    this.root.setEnabled(on);
    if (!on) return;
    const w = RealFlight.lastWind;
    const speed = Math.hypot(w.x, w.z);
    const k = Math.min(1, Math.max(0, dtMs) / 200);
    if (speed > 0.05) {
      const target = Math.atan2(w.x, w.z);
      let d = target - this.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.yaw += d * k;
    }
    // 5 m/s 以上幾乎水平；沒風垂下來
    const targetDroop = 1.35 * (1 - Math.min(1, speed / 5));
    this.droop += (targetDroop - this.droop) * k;
    this.pivot.rotation.y = this.yaw;
    this.pivot.rotation.x = this.droop;
  }
}
