import * as THREE from 'three';
import type { ArenaId } from '../physics/arena';
import type { Vec3 } from '../math/vec3';
import { DOME_LAMPS } from './arena-dome';
import { GYM } from './arena-gym';
import { DRONE_LAYER } from './drone-mesh';

/** Sun direction (towards the sun) over the open field. */
export const SUN_DIR = new THREE.Vector3(30, 80, 20).normalize();
/** Dome lamps that cast shadows: the ones nearest the craft (36 shadow maps would exceed GPU limits). */
export const DOME_SHADOW_LAMPS = 4;
const LAMP_COLOR = '#fff4dc';
const SUN_BOX = 35; // m, half-size of the sun's shadow area, centred on the craft

/** Gym: four corners and the middle of both long walls, just under the 15 m ceiling, aimed in towards the floor. */
export const GYM_LAMPS: readonly THREE.Vector3[] = [[-1, -1], [1, -1], [-1, 1], [1, 1], [-1, 0], [1, 0]].map(
  ([sx, sz]) => new THREE.Vector3(sx! * (GYM.width / 2 - 5), GYM.height - 0.5, sz! * (GYM.length / 2 - 5)),
);

/** Fill light per arena (sky / bounce), on top of the lamps or the sun. */
const FILL: Record<ArenaId, { hemi: number; ambient: number }> = {
  gym: { hemi: 0.7, ambient: 0.35 },
  dome: { hemi: 0.7, ambient: 0.35 },
  grass: { hemi: 1.0, ambient: 0.3 },
};

function spot(at: THREE.Vector3, aim: THREE.Vector3, candela: number, angle: number, shadow: { size: number; focus: number } | null): THREE.SpotLight {
  const l = new THREE.SpotLight(LAMP_COLOR, candela, 0, angle, 0.5, 2);
  l.position.copy(at);
  l.target.position.copy(aim);
  if (shadow) {
    l.castShadow = true;
    l.shadow.mapSize.set(shadow.size, shadow.size);
    l.shadow.focus = shadow.focus;
    l.shadow.camera.near = 1;
    l.shadow.camera.far = 150;
    l.shadow.bias = -0.0004;
    l.shadow.normalBias = 0.02;
    l.shadow.camera.layers.enable(DRONE_LAYER); // the craft (external-camera layer) casts too
  }
  return l;
}

/**
 * Per-arena lights with shadows: gym 6 ceiling lamps, dome 36 roof lamps (the nearest few cast shadows),
 * open field one sun whose shadow area follows the craft. Only the current arena's lights are on.
 */
export class ArenaLighting {
  readonly group = new THREE.Group();
  private readonly sets: Record<ArenaId, THREE.Group> = { gym: new THREE.Group(), dome: new THREE.Group(), grass: new THREE.Group() };
  private readonly hemi = new THREE.HemisphereLight('#ffffff', '#8a8a8a', 1);
  private readonly ambient = new THREE.AmbientLight('#ffffff', 0.3);
  private readonly sun = new THREE.DirectionalLight('#fff8ec', 2.6);
  private readonly domePlain: THREE.SpotLight[];
  private readonly domeShadow: THREE.SpotLight[];
  private readonly casters: THREE.Light[] = [];
  private arena: ArenaId = 'gym';

  constructor() {
    for (const at of GYM_LAMPS) {
      const l = spot(at, new THREE.Vector3(at.x * 0.4, 0, at.z * 0.4), 800, 1.2, { size: 1024, focus: 1 });
      this.sets.gym.add(l, l.target);
    }
    // 36 lamps: DOME_SHADOW_LAMPS of them cast shadows and are moved to the lamps nearest the craft.
    const lamps = DOME_LAMPS.map((at, i) => spot(at, new THREE.Vector3(at.x, 0, at.z), 400, 1.05, i < DOME_SHADOW_LAMPS ? { size: 1024, focus: 0.5 } : null));
    this.domeShadow = lamps.slice(0, DOME_SHADOW_LAMPS);
    this.domePlain = lamps.slice(DOME_SHADOW_LAMPS);
    for (const l of lamps) this.sets.dome.add(l, l.target);

    const s = this.sun.shadow;
    this.sun.castShadow = true;
    s.mapSize.set(1024, 1024); // ~7 cm per texel over the 70 m box
    Object.assign(s.camera, { left: -SUN_BOX, right: SUN_BOX, top: SUN_BOX, bottom: -SUN_BOX, near: 1, far: 400 });
    s.camera.updateProjectionMatrix();
    s.bias = -0.0005;
    s.normalBias = 0.03;
    s.camera.layers.enable(DRONE_LAYER);
    const disc = new THREE.Mesh(new THREE.SphereGeometry(40, 24, 12), new THREE.MeshBasicMaterial({ color: '#fff6c8', fog: false }));
    disc.position.copy(SUN_DIR).multiplyScalar(1500);
    this.sets.grass.add(this.sun, this.sun.target, disc);

    this.casters.push(...this.sets.gym.children.filter((o): o is THREE.SpotLight => o instanceof THREE.SpotLight), ...this.domeShadow, this.sun);
    this.group.add(this.hemi, this.ambient, ...Object.values(this.sets));
    this.setArena('gym');
    this.follow({ x: 0, y: 0, z: 0 });
  }

  setArena(id: ArenaId): void {
    this.arena = id;
    for (const [key, set] of Object.entries(this.sets)) set.visible = key === id;
    this.hemi.intensity = FILL[id].hemi;
    this.ambient.intensity = FILL[id].ambient;
  }

  /** Shadows on or off (off skips every shadow pass: for slow GPUs). */
  setShadows(on: boolean): void {
    for (const l of this.casters) l.castShadow = on;
  }

  /** Keeps the shadows where the craft is: the sun's shadow box, or the dome's nearest shadow lamps. */
  follow(p: Vec3): void {
    if (this.arena === 'grass') {
      this.sun.target.position.set(p.x, p.y, p.z);
      this.sun.position.copy(SUN_DIR).multiplyScalar(200).add(this.sun.target.position);
    } else if (this.arena === 'dome') {
      const order = [...DOME_LAMPS].sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      [...this.domeShadow, ...this.domePlain].forEach((l, i) => {
        const at = order[i]!;
        l.position.copy(at);
        l.target.position.set(at.x, 0, at.z);
      });
    }
  }
}

/**
 * Arena meshes receive shadows and cast them, except lamps / screens (unlit), meshes marked
 * `userData.shadow = 'receive'` (receive only) and `'none'` (roof / ceiling above the lamps).
 */
export function enableShadows(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.userData.shadow === 'none') return;
    o.receiveShadow = true;
    const unlit = (Array.isArray(o.material) ? o.material : [o.material]).every((m) => m instanceof THREE.MeshBasicMaterial);
    o.castShadow = !unlit && o.userData.shadow !== 'receive';
  });
}
