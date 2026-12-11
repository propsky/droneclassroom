import { t } from '../i18n/i18n';
import {
  Color3,
  Color4,
  Engine,
  FreeCamera,
  HDRCubeTexture,
  ImageProcessingConfiguration,
  MeshBuilder,
  Quaternion,
  Scene,
  Vector3,
  Viewport,
  type AbstractMesh,
  type Camera,
  type Mesh,
} from '@babylonjs/core';
import type { Ghost } from '../analysis/ghosts';
import { DEFAULT_DRONE, maxThrustN } from '../config/drone';
import type { ArenaId, Arena } from '../physics/arena';
import type { FlightSample } from '../sim/sample';
import { DRONE_MASK, flat, WORLD_MASK } from './bjs';
import { buildGrass } from './arena-grass';
import { buildDome } from './arena-dome';
import { buildGym, type ArenaBuild } from './arena-gym';
import { ArenaLighting } from './lighting';
import { WeedField } from './weeds';
import { fieldGround } from './weed-ground';
import { bladeWeeds } from './weed-look';
import { TruckView } from './truck-view';
import { GRASS_START } from '../physics/obstacles';
import { externalPose, gogglePose, HeadingTracker, verticalFov, type RigSettings } from './camera-rig';
import { buildDrone, type DroneModel } from './drone-mesh';
import { GhostView } from './ghosts';
import { NoseArrow } from './nose-arrow';
import { ThrustArrow } from './thrust-arrow';
import { StrobeView } from './strobe';
import { ThrustTicks } from './thrust-ticks';
import { TrailView } from './trail';
import type { TrailColorBy } from './trail-color';
import { HeadingTicks } from './heading-ticks';
import { ReferenceView } from './reference-view';
import { CourseView } from './course-view';
import { GateView } from './gate-view';
import { XrayMarker } from './xray-marker';
import { lineBlocked } from '../physics/line-of-sight';
import type { Mark } from '../drills/types';
import type { Vec3 } from '../math/vec3';
import { MotorTrails } from './motor-trails';
import { SKY_HDR } from './texture-assets';

export interface GoggleSettings {
  uptiltDeg: number; // 0..60
  fovDeg: number; // horizontal
}

/** Analysis layers drawn in the external view only (spec: 軌跡、ghost、推力箭頭). */
export interface Overlays {
  trail: readonly FlightSample[]; // up to the displayed time
  ended: boolean; // show the end marker
  ghosts: readonly Ghost[];
  showTrail: boolean;
  trailStyle: 'line' | 'motors';
  headingTicks: boolean;
  colorBy: TrailColorBy;
  thrustTicks: boolean;
  strobe: boolean;
  strobeLite: boolean;
  showGhosts: boolean;
  spread: boolean;
  showNose: boolean; // arrow out of the nose
  reference: readonly FlightSample[] | null; // correct demo beside a mistake demo
  course: { marks: readonly Mark[]; origin: Vec3 } | null; // a drill's course (both cameras)
  raceNext?: number | null; // CREAFLY：穿門賽道的下一道門（null／沒給＝沒開賽道）
}

const BACKGROUND: Record<ArenaId, string> = { gym: '#2a2d33', dome: '#2a2d33', grass: '#a9cde8' };
const MAX_PIXEL_RATIO = 1.5;

/**
 * CREAFLY：兩個畫面（FPV 與外部視角）共用一個全視窗的 WebGL 畫布，各自畫在自己面板的位置（viewport），
 * 只有一份場景、一份 GPU 資源，也不用把畫面複製到別的畫布。原作是兩個 WebGLRenderer。
 * 畫布在所有介面元素底下、不吃滑鼠；面板裡原本的 <canvas> 留著當位置與滑鼠事件的佔位。
 */
function glCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.id = 'scene-gl';
  c.setAttribute('aria-hidden', 'true');
  Object.assign(c.style, { position: 'fixed', left: '0', top: '0', width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: '0', display: 'block' });
  document.body.insertBefore(c, document.body.firstChild);
  return c;
}

function engine(canvas: HTMLCanvasElement): Engine {
  try {
    const e = new Engine(canvas, true, { alpha: true, premultipliedAlpha: true, stencil: true, powerPreference: 'high-performance', preserveDrawingBuffer: false }, false);
    e.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
    return e;
  } catch (error) {
    throw new Error(t('error.webgl', { reason: error instanceof Error ? error.message : String(error) }));
  }
}

/** 佔位元素在全視窗畫布上的 viewport（GL 座標原點在左下）；看不到時為 null。 */
function viewportOf(el: HTMLElement): { vp: Viewport; aspect: number } | null {
  const r = el.getBoundingClientRect();
  const W = window.innerWidth;
  const H = window.innerHeight;
  if (r.width < 2 || r.height < 2 || W === 0 || H === 0 || el.offsetParent === null) return null;
  return { vp: new Viewport(r.left / W, 1 - r.bottom / H, r.width / W, r.height / H), aspect: r.width / r.height };
}

/** Both viewports render the same scene from the same FlightSample. */
export class SceneView {
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly arenas: Record<ArenaId, ArenaBuild>;
  private readonly drone: DroneModel;
  private readonly extCam: FreeCamera;
  private readonly gogCam: FreeCamera;
  private readonly heading = new HeadingTracker();
  private readonly trail: TrailView;
  private readonly motors: MotorTrails;
  private readonly headingTicks: HeadingTicks;
  private readonly ticks: ThrustTicks;
  private readonly strobe: StrobeView;
  private readonly ghosts: GhostView;
  private readonly reference: ReferenceView;
  private readonly course: CourseView;
  private readonly gates: GateView;
  private readonly xray: XrayMarker;
  private readonly thrust: ThrustArrow;
  private readonly nose: NoseArrow;
  private droneScale = 1;
  private readonly lighting: ArenaLighting;
  private readonly weeds: WeedField;
  private readonly truck: TruckView;
  private readonly backdrop: Mesh;
  private sky: AbstractMesh | null = null;
  private arena: ArenaId = 'gym';
  private lastFrame = performance.now();

  constructor(private readonly extCanvas: HTMLCanvasElement, private readonly goggleCanvas: HTMLCanvasElement) {
    this.engine = engine(glCanvas());
    const scene = (this.scene = new Scene(this.engine));
    scene.useRightHandedSystem = true;
    scene.clearColor = new Color4(0, 0, 0, 0);
    scene.skipPointerMovePicking = true;
    // 寫實一點的色調：ACES 色調映射、略提對比（標記與軌跡用另一組不套映射的設定，顏色不變）
    const ip = scene.imageProcessingConfiguration;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.exposure = 1.15;
    ip.contrast = 1.08;

    // 背景：各場地的底色球（HDR 天空載入前、室內場地）
    this.backdrop = MeshBuilder.CreateSphere('backdrop', { diameter: 1800, segments: 8, sideOrientation: 1 }, scene);
    this.backdrop.material = flat(scene, 'backdrop', BACKGROUND.gym, { fog: false });
    this.backdrop.infiniteDistance = true;
    this.backdrop.isPickable = false;
    this.loadSky();

    this.lighting = new ArenaLighting(scene);
    this.arenas = { gym: buildGym(scene), dome: buildDome(scene), grass: buildGrass(scene) };
    for (const [id, a] of Object.entries(this.arenas) as [ArenaId, ArenaBuild][]) {
      this.lighting.cast(id, a.casters);
      for (const m of a.receivers) m.receiveShadows = true;
    }
    this.weeds = new WeedField(GRASS_START, fieldGround(), bladeWeeds());
    this.weeds.attach(scene).parent = this.arenas.grass.root;
    this.truck = new TruckView(scene);
    this.truck.root.parent = this.arenas.grass.root;
    this.lighting.cast('grass', this.truck.meshes);
    for (const m of this.truck.meshes) m.receiveShadows = true;

    this.drone = buildDrone(scene, 'drone');
    this.drone.root.rotationQuaternion = new Quaternion();
    this.lighting.cast('all', this.drone.parts);
    for (const m of this.drone.parts) m.receiveShadows = true;

    this.trail = new TrailView(scene);
    this.motors = new MotorTrails(scene);
    this.headingTicks = new HeadingTicks(scene);
    this.ticks = new ThrustTicks(scene);
    this.strobe = new StrobeView(scene);
    this.ghosts = new GhostView(scene);
    this.reference = new ReferenceView(scene);
    this.course = new CourseView(scene);
    this.gates = new GateView(scene);
    this.xray = new XrayMarker(scene);
    this.thrust = new ThrustArrow(scene, DEFAULT_DRONE);
    this.nose = new NoseArrow(scene);

    this.extCam = new FreeCamera('ext', new Vector3(0, 2, 5), scene, false);
    this.extCam.minZ = 0.05;
    this.extCam.maxZ = 2000;
    this.extCam.layerMask = WORLD_MASK | DRONE_MASK;
    this.gogCam = new FreeCamera('goggle', new Vector3(0, 1, 0), scene, false);
    this.gogCam.minZ = 0.02;
    this.gogCam.maxZ = 2000;
    this.gogCam.layerMask = WORLD_MASK;
    this.gogCam.rotationQuaternion = new Quaternion();
    for (const c of [this.extCam, this.gogCam]) c.inputs.clear();
    scene.activeCameras = [this.gogCam, this.extCam];

    this.setArena('gym');
    window.addEventListener('resize', () => this.engine.resize());
  }

  /** V1 的 HDRI 天空：天空盒與環境反射（PBR 材質的光澤）。載入失敗就維持底色球。 */
  private loadSky(): void {
    try {
      const hdr = new HDRCubeTexture(SKY_HDR, this.scene, 128, false, true, false, true, () => {
        this.scene.environmentTexture = hdr;
        const box = this.scene.createDefaultSkybox(hdr, true, 1600, 0.02, true);
        if (box) {
          if (box.material && 'fogEnabled' in box.material) (box.material as { fogEnabled: boolean }).fogEnabled = false;
          box.isPickable = false;
          this.sky = box;
          this.applyBackground();
        }
      }, (msg) => console.warn('V2：HDR 天空載入失敗，維持純色背景。', msg));
    } catch (e) {
      console.warn('V2：HDR 天空初始化失敗。', e);
    }
  }

  private applyBackground(): void {
    const outdoors = this.arena === 'grass';
    this.sky?.setEnabled(outdoors);
    this.backdrop.setEnabled(!(outdoors && this.sky));
    (this.backdrop.material as unknown as { emissiveColor: Color3 }).emissiveColor = Color3.FromHexString(BACKGROUND[this.arena]);
  }

  setArena(id: ArenaId): void {
    this.arena = id;
    for (const [key, a] of Object.entries(this.arenas)) a.root.setEnabled(key === id);
    this.lighting.setArena(id);
    const s = this.scene;
    if (id === 'grass') {
      s.fogMode = Scene.FOGMODE_LINEAR;
      s.fogStart = 450;
      s.fogEnd = 1300;
      s.fogColor = Color3.FromHexString(BACKGROUND.grass);
    } else {
      s.fogMode = Scene.FOGMODE_NONE;
    }
    this.applyBackground();
    this.heading.reset();
  }

  setShadows(on: boolean): void {
    this.lighting.setShadows(on);
  }

  /** Display-only scale (1–4×); collision and physics are unchanged. */
  setDroneScale(scale: number): void {
    this.drone.root.scaling.setAll(scale);
    this.droneScale = scale;
  }

  render(sample: FlightSample, rig: RigSettings, goggle: GoggleSettings, arena: Arena, o: Overlays): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    const { pos, q } = sample.state;
    this.drone.root.position.set(pos.x, pos.y, pos.z);
    this.drone.root.rotationQuaternion!.set(q.x, q.y, q.z, q.w);
    const quadMotors = sample.state.crashed ? undefined : sample.state.quad?.motors; // CREAFLY：擬真模型：四支槳各自照馬達推力轉
    this.drone.spin(dt, sample.thrust / maxThrustN(DEFAULT_DRONE), quadMotors?.map((m) => (4 * m) / maxThrustN(DEFAULT_DRONE)));
    this.lighting.follow(pos);
    if (this.arena === 'grass') {
      this.weeds.follow(pos);
      this.truck.update(sample.t); // sim time: replays show the truck where it was
    }
    const heading = this.heading.update(q);
    const along = { x: -Math.sin(heading), z: -Math.cos(heading) };
    this.trail.root.setEnabled(o.showTrail);
    const motors = o.trailStyle === 'motors';
    this.motors.root.setEnabled(o.showTrail && motors);
    if (o.showTrail) {
      this.trail.update(o.trail, o.ended, this.droneScale, o.colorBy); // the centre pipe always shows
      if (motors) this.motors.update(o.trail, this.droneScale);
    }
    this.headingTicks.update(o.trail, o.showTrail && o.headingTicks, this.droneScale);
    this.ticks.update(o.trail, o.showTrail && o.thrustTicks, this.droneScale);
    this.strobe.update(o.trail, o.showTrail && o.strobe, o.strobeLite, this.droneScale, goggle.uptiltDeg);
    this.ghosts.update(o.ghosts, o.showGhosts, o.spread, along, this.droneScale);
    this.thrust.update(sample, this.droneScale);
    this.nose.update(sample, o.showNose, this.droneScale);
    this.reference.update(o.reference, this.droneScale);
    this.course.update(o.course);
    this.gates.update(o.raceNext ?? null);

    this.fitCanvas();
    const cams: Camera[] = [];
    const gv = viewportOf(this.goggleCanvas);
    if (gv) {
      const g = gogglePose(pos, q, goggle.uptiltDeg);
      this.gogCam.position.set(g.position.x, g.position.y, g.position.z);
      this.gogCam.rotationQuaternion!.set(g.q.x, g.q.y, g.q.z, g.q.w);
      this.gogCam.viewport = gv.vp;
      this.gogCam.fov = (verticalFov(goggle.fovDeg, gv.aspect) * Math.PI) / 180;
      cams.push(this.gogCam);
    }
    const ev = viewportOf(this.extCanvas);
    if (ev) {
      const pose = externalPose(pos, heading, rig, arena);
      this.extCam.position.set(pose.position.x, pose.position.y, pose.position.z);
      this.extCam.setTarget(new Vector3(pose.target.x, pose.target.y, pose.target.z));
      this.extCam.viewport = ev.vp;
      this.extCam.fov = (pose.fovDeg * Math.PI) / 180;
      cams.push(this.extCam);
      // CREAFLY：被樹擋住時畫透視標記（障礙物用碰撞外形；移動的卡車也算，賽道門框太細不算）
      const obstacles = [...arena.obstacles.filter((ob) => ob.name !== 'gate'), ...(arena.movers?.(sample.t) ?? [])];
      this.xray.update(lineBlocked(pose.position, pos, obstacles) ? pos : null, this.droneScale);
    } else this.xray.update(null, this.droneScale);
    this.scene.activeCameras = cams;
    if (cams.length === 0) return;
    this.engine.beginFrame();
    this.scene.render();
    this.engine.endFrame();
  }

  /** 視窗大小或像素比改變時重設畫布大小。 */
  private fitCanvas(): void {
    const c = this.engine.getRenderingCanvas()!;
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    const [w, h] = [Math.floor(window.innerWidth * ratio), Math.floor(window.innerHeight * ratio)];
    if (c.width !== w || c.height !== h) {
      this.engine.setHardwareScalingLevel(1 / ratio);
      this.engine.resize();
    }
  }

  /** Index of the trail sample nearest to a screen point in the external view (within maxPx), or null. */
  pickTrail(clientX: number, clientY: number, samples: readonly FlightSample[], maxPx = 14): number | null {
    const rect = this.extCanvas.getBoundingClientRect();
    const m = this.extCam.getTransformationMatrix().m; // view × projection（列向量慣例）
    const stride = Math.max(1, Math.floor(samples.length / 4000));
    let best: number | null = null;
    let bestD = maxPx * maxPx;
    for (let i = 0; i < samples.length; i += stride) {
      const p = samples[i]!.state.pos;
      const w = p.x * m[3]! + p.y * m[7]! + p.z * m[11]! + m[15]!;
      if (w <= 1e-6) continue; // behind the camera
      const x = (p.x * m[0]! + p.y * m[4]! + p.z * m[8]! + m[12]!) / w;
      const y = (p.x * m[1]! + p.y * m[5]! + p.z * m[9]! + m[13]!) / w;
      const dx = ((x + 1) / 2) * rect.width - (clientX - rect.left);
      const dy = ((1 - y) / 2) * rect.height - (clientY - rect.top);
      if (dx * dx + dy * dy < bestD) {
        bestD = dx * dx + dy * dy;
        best = i;
      }
    }
    return best;
  }
}
