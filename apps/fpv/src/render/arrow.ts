import { Matrix, Mesh, MeshBuilder, Quaternion, TransformNode, Vector3, type Scene, type StandardMaterial } from '@babylonjs/core';
import { DRONE_MASK, flat, srgb } from './bjs';

/**
 * 箭頭（原作的 THREE.ArrowHelper）：細桿＋圓錐頭，從原點沿 +Y；`set` 調方向、長度、頭的大小。
 * 桿和頭各一個單位網格，靠縮放擺位置，不用每幀重建。
 */
export class Arrow {
  readonly root: TransformNode;
  private readonly shaft: Mesh;
  private readonly head: Mesh;
  private readonly mat: StandardMaterial;
  private readonly q = new Quaternion();

  constructor(scene: Scene, name: string, color: string) {
    this.root = new TransformNode(name, scene);
    this.root.rotationQuaternion = new Quaternion();
    this.mat = flat(scene, name, color);
    this.shaft = MeshBuilder.CreateCylinder(`${name}-shaft`, { height: 1, diameter: 1, tessellation: 8 }, scene);
    this.shaft.bakeTransformIntoVertices(Matrix.Translation(0, 0.5, 0));
    this.head = MeshBuilder.CreateCylinder(`${name}-head`, { height: 1, diameterTop: 0, diameterBottom: 1, tessellation: 12 }, scene);
    this.head.bakeTransformIntoVertices(Matrix.Translation(0, 0.5, 0));
    for (const m of [this.shaft, this.head]) {
      m.material = this.mat;
      m.parent = this.root;
      m.layerMask = DRONE_MASK;
      m.isPickable = false;
    }
  }

  /** 從 `at` 沿單位向量 `dir`，總長 `length`，頭長 `headLength`、頭寬 `headWidth`。 */
  set(at: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, length: number, headLength: number, headWidth: number): void {
    this.root.position.set(at.x, at.y, at.z);
    Quaternion.FromUnitVectorsToRef(Vector3.Up(), new Vector3(dir.x, dir.y, dir.z), this.q);
    this.root.rotationQuaternion!.copyFrom(this.q);
    const shaft = Math.max(0, length - headLength);
    const w = headWidth * 0.18; // ArrowHelper 的桿是 1 px 線；給一點粗細才看得到
    this.shaft.scaling.set(w, Math.max(1e-4, shaft), w);
    this.head.position.y = shaft;
    this.head.scaling.set(headWidth, headLength, headWidth);
  }

  setColor(color: string): void {
    this.mat.emissiveColor = srgb(color);
  }

  setVisible(on: boolean): void {
    this.root.setEnabled(on);
  }
}
