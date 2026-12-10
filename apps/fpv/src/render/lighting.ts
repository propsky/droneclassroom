import {
  Color3,
  DirectionalLight,
  HemisphericLight,
  MeshBuilder,
  ShadowGenerator,
  SpotLight,
  TransformNode,
  Vector3,
  type AbstractMesh,
  type Light,
  type Scene,
} from '@babylonjs/core';
import type { ArenaId } from '../physics/arena';
import type { Vec3 } from '../math/vec3';
import { flat, srgb } from './bjs';
import { DOME_LAMPS } from './arena-dome';
import { GYM } from './arena-gym';

/** Sun direction (towards the sun) over the open field. */
export const SUN_DIR = new Vector3(30, 80, 20).normalize();
/** Dome lamps that cast shadows: the ones nearest the craft. */
export const DOME_SHADOW_LAMPS = 4;
const LAMP_COLOR = '#fff4dc';
const SUN_BOX = 35; // m, half-size of the sun's shadow area, centred on the craft

/** Gym: four corners and the middle of both long walls, just under the 15 m ceiling, aimed in towards the floor. */
export const GYM_LAMPS: readonly Vector3[] = [[-1, -1], [1, -1], [-1, 1], [1, 1], [-1, 0], [1, 0]].map(
  ([sx, sz]) => new Vector3(sx! * (GYM.width / 2 - 5), GYM.height - 0.5, sz! * (GYM.length / 2 - 5)),
);

/**
 * CREAFLY：Babylon 的 PBR 光源不除以 π（Three.js 的 Lambert 會），所以強度約為原作的 1/π。
 * 巨蛋原作 36 盞燈全部即時打光；這裡只留離機最近的 4 盞（會投影），其餘的照明改由較強的半球光代替，
 * 看起來一樣亮、每個像素只算幾盞燈（教室電腦也跑得動）。
 */
const FILL: Record<ArenaId, { hemi: number; env: number }> = {
  gym: { hemi: 0.55, env: 0.25 },
  dome: { hemi: 0.95, env: 0.25 },
  grass: { hemi: 0.42, env: 0.7 },
};
const SPOT_GYM = 800 / Math.PI;
const SPOT_DOME = 1100 / Math.PI;
const SUN = 2.6 / Math.PI * 1.35;

function spot(scene: Scene, name: string, at: Vector3, aim: Vector3, candela: number, halfAngle: number, shadow: number | null): [SpotLight, ShadowGenerator | null] {
  const dir = aim.subtract(at).normalize();
  const l = new SpotLight(name, at.clone(), dir, 2 * halfAngle, 2, scene);
  l.innerAngle = 2 * halfAngle * 0.5; // 原作 penumbra 0.5
  l.diffuse = srgb(LAMP_COLOR).toLinearSpace();
  l.specular = l.diffuse.clone();
  l.intensity = candela;
  if (shadow === null) return [l, null];
  l.shadowMinZ = 1;
  l.shadowMaxZ = 150;
  const g = new ShadowGenerator(shadow, l);
  g.usePercentageCloserFiltering = true;
  g.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
  g.bias = 0.0006;
  g.normalBias = 0.02;
  return [l, g];
}

/**
 * Per-arena lights with shadows: gym 6 ceiling lamps, dome the 4 roof lamps nearest the craft (they move with it),
 * open field one sun whose shadow area follows the craft. Only the current arena's lights are on.
 */
export class ArenaLighting {
  readonly root: TransformNode;
  private readonly hemi: HemisphericLight;
  private readonly sun: DirectionalLight;
  private readonly sets: Record<ArenaId, Light[]> = { gym: [], dome: [], grass: [] };
  private readonly gens: Record<ArenaId, ShadowGenerator[]> = { gym: [], dome: [], grass: [] };
  private readonly domeLamps: SpotLight[] = [];
  private readonly casters: Light[] = [];
  private arena: ArenaId = 'gym';
  private shadows = true;

  constructor(private readonly scene: Scene) {
    this.root = new TransformNode('lighting', scene);
    this.hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
    this.hemi.groundColor = srgb('#8a8a8a').toLinearSpace();
    this.hemi.specular = Color3.Black();

    GYM_LAMPS.forEach((at, i) => {
      const [l, g] = spot(scene, `gym-lamp${i}`, at, new Vector3(at.x * 0.4, 0, at.z * 0.4), SPOT_GYM, 1.2, 1024);
      this.sets.gym.push(l);
      this.gens.gym.push(g!);
      this.casters.push(l);
    });
    for (let i = 0; i < DOME_SHADOW_LAMPS; i++) {
      const at = DOME_LAMPS[i]!;
      const [l, g] = spot(scene, `dome-lamp${i}`, at, new Vector3(at.x, 0, at.z), SPOT_DOME, 1.05, 1024);
      this.sets.dome.push(l);
      this.gens.dome.push(g!);
      this.domeLamps.push(l);
      this.casters.push(l);
    }

    this.sun = new DirectionalLight('sun', SUN_DIR.scale(-1), scene);
    this.sun.diffuse = srgb('#fff8ec').toLinearSpace();
    this.sun.intensity = SUN;
    this.sun.autoUpdateExtends = false;
    this.sun.orthoLeft = -SUN_BOX;
    this.sun.orthoRight = SUN_BOX;
    this.sun.orthoTop = SUN_BOX;
    this.sun.orthoBottom = -SUN_BOX;
    this.sun.shadowMinZ = 1;
    this.sun.shadowMaxZ = 400;
    const sg = new ShadowGenerator(2048, this.sun);
    sg.usePercentageCloserFiltering = true;
    sg.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
    sg.bias = 0.0008;
    sg.normalBias = 0.03;
    this.gens.grass.push(sg);
    this.sets.grass.push(this.sun);
    this.casters.push(this.sun);
    // 太陽本體（遠處的亮球，不吃霧）
    const disc = MeshBuilder.CreateSphere('sun-disc', { diameter: 80, segments: 12 }, scene);
    disc.material = flat(scene, 'sun-disc', '#fff6c8', { fog: false });
    disc.position = SUN_DIR.scale(1500);
    disc.infiniteDistance = true;
    disc.isPickable = false;
    this.sunDisc = disc;

    this.setArena('gym');
    this.follow({ x: 0, y: 0, z: 0 });
  }

  private readonly sunDisc: AbstractMesh;

  /** 所有會投影的光源（測試與陰影開關用）。 */
  get shadowLights(): readonly Light[] {
    return this.casters;
  }

  /** `meshes` 在 `arena` 投影（'all'：每個場地都投，例如無人機）。 */
  cast(arena: ArenaId | 'all', meshes: readonly AbstractMesh[]): void {
    const gens = arena === 'all' ? Object.values(this.gens).flat() : this.gens[arena];
    for (const g of gens) for (const m of meshes) g.addShadowCaster(m, false);
  }

  setArena(id: ArenaId): void {
    this.arena = id;
    for (const [key, set] of Object.entries(this.sets)) for (const l of set) l.setEnabled(key === id);
    this.sunDisc.setEnabled(id === 'grass');
    this.hemi.intensity = FILL[id].hemi;
    this.scene.environmentIntensity = FILL[id].env;
    this.applyShadows();
  }

  /** Shadows on or off (off skips every shadow pass: for slow GPUs). */
  setShadows(on: boolean): void {
    this.shadows = on;
    this.applyShadows();
  }

  private applyShadows(): void {
    for (const l of this.casters) l.shadowEnabled = this.shadows;
  }

  /** Keeps the shadows where the craft is: the sun's shadow box, or the dome's nearest shadow lamps. */
  follow(p: Vec3): void {
    if (this.arena === 'grass') {
      this.sun.position.set(p.x + SUN_DIR.x * 200, p.y + SUN_DIR.y * 200, p.z + SUN_DIR.z * 200);
    } else if (this.arena === 'dome') {
      const order = [...DOME_LAMPS].sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      this.domeLamps.forEach((l, i) => {
        const at = order[i]!;
        l.position.copyFrom(at);
        l.direction.set(0, -1, 0);
      });
    }
  }
}
