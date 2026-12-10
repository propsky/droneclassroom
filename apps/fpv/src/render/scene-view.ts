import { t } from '../i18n/i18n';
import * as THREE from 'three';
import type { Ghost } from '../analysis/ghosts';
import { DEFAULT_DRONE } from '../config/drone';
import type { ArenaId, Arena } from '../physics/arena';
import type { FlightSample } from '../sim/sample';
import { buildGrass } from './arena-grass';
import { buildDome } from './arena-dome';
import { buildGym } from './arena-gym';
import { ArenaLighting, enableShadows } from './lighting';
import { WeedField } from './weeds';
import { fieldGround } from './weed-ground';
import { bladeWeeds } from './weed-look';
import { TruckView } from './truck-view';
import { GRASS_START } from '../physics/obstacles';
import { externalPose, gogglePose, HeadingTracker, verticalFov, type RigSettings } from './camera-rig';
import { buildDrone, DRONE_LAYER } from './drone-mesh';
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
import type { Mark } from '../drills/types';
import type { Vec3 } from '../math/vec3';
import { MotorTrails } from './motor-trails';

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
}

const BACKGROUND: Record<ArenaId, string> = { gym: '#2a2d33', dome: '#2a2d33', grass: '#a9cde8' };

function renderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  let r: THREE.WebGLRenderer;
  try {
    r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (error) {
    throw new Error(t('error.webgl', { reason: error instanceof Error ? error.message : String(error) }));
  }
  r.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap;
  return r;
}

function fit(r: THREE.WebGLRenderer, cam: THREE.PerspectiveCamera): number {
  const c = r.domElement;
  const w = c.clientWidth;
  const h = c.clientHeight;
  const size = r.getSize(new THREE.Vector2());
  if (w > 0 && h > 0 && (size.x !== w || size.y !== h)) r.setSize(w, h, false);
  return h > 0 ? w / h : 1;
}

/** Both viewports render the same scene from the same FlightSample. */
export class SceneView {
  private readonly ext: THREE.WebGLRenderer;
  private readonly goggle: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly arenas: Record<ArenaId, THREE.Group>;
  private readonly drone = buildDrone();
  private readonly extCam = new THREE.PerspectiveCamera(50, 1, 0.05, 2000);
  private readonly gogCam = new THREE.PerspectiveCamera(90, 4 / 3, 0.02, 2000);
  private readonly heading = new HeadingTracker();
  private readonly trail = new TrailView();
  private readonly motors = new MotorTrails();
  private readonly headingTicks = new HeadingTicks();
  private readonly ticks = new ThrustTicks();
  private readonly strobe = new StrobeView();
  private readonly ghosts = new GhostView();
  private readonly reference = new ReferenceView();
  private readonly course = new CourseView();
  private readonly thrust = new ThrustArrow(DEFAULT_DRONE);
  private readonly nose = new NoseArrow();
  private droneScale = 1;
  private readonly lighting = new ArenaLighting();
  private readonly weeds = new WeedField(GRASS_START, fieldGround(), bladeWeeds());
  private readonly truck = new TruckView();

  constructor(extCanvas: HTMLCanvasElement, goggleCanvas: HTMLCanvasElement) {
    this.ext = renderer(extCanvas);
    this.goggle = renderer(goggleCanvas);
    this.arenas = { gym: buildGym(), dome: buildDome(), grass: buildGrass() };
    this.arenas.grass.add(this.weeds.mesh, this.truck.group);
    this.scene.add(this.arenas.gym, this.arenas.dome, this.arenas.grass, this.drone, this.trail.group, this.motors.group, this.headingTicks.lines, this.ticks.lines, this.strobe.group, this.ghosts.group, this.reference.group, this.course.group, this.thrust.arrow, this.nose.arrow);
    for (const a of Object.values(this.arenas)) enableShadows(a);
    this.scene.add(this.lighting.group);
    this.extCam.layers.enable(DRONE_LAYER);
    this.gogCam.layers.disable(DRONE_LAYER);
    this.setArena('gym');
  }

  setArena(id: ArenaId): void {
    for (const [key, group] of Object.entries(this.arenas)) group.visible = key === id;
    this.lighting.setArena(id);
    this.scene.background = new THREE.Color(BACKGROUND[id]);
    this.scene.fog = id === 'grass' ? new THREE.Fog(BACKGROUND.grass, 450, 1300) : null;
    this.heading.reset();
  }

  setShadows(on: boolean): void {
    this.lighting.setShadows(on);
  }

  /** Display-only scale (1–4×); collision and physics are unchanged. */
  setDroneScale(scale: number): void {
    this.drone.scale.setScalar(scale);
    this.droneScale = scale;
  }

  render(sample: FlightSample, rig: RigSettings, goggle: GoggleSettings, arena: Arena, o: Overlays): void {
    const { pos, q } = sample.state;
    this.drone.position.set(pos.x, pos.y, pos.z);
    this.drone.quaternion.set(q.x, q.y, q.z, q.w);
    this.lighting.follow(pos);
    if (this.arenas.grass.visible) {
      this.weeds.follow(pos);
      this.truck.update(sample.t); // sim time: replays show the truck where it was
    }
    const heading = this.heading.update(q);
    const along = new THREE.Vector3(-Math.sin(heading), 0, -Math.cos(heading));
    this.trail.group.visible = o.showTrail;
    const motors = o.trailStyle === 'motors';
    this.motors.group.visible = o.showTrail && motors;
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

    const pose = externalPose(pos, heading, rig, arena);
    this.extCam.position.set(pose.position.x, pose.position.y, pose.position.z);
    this.extCam.lookAt(pose.target.x, pose.target.y, pose.target.z);
    this.extCam.fov = pose.fovDeg;
    this.extCam.aspect = fit(this.ext, this.extCam);
    this.extCam.updateProjectionMatrix();
    this.ext.render(this.scene, this.extCam);

    const g = gogglePose(pos, q, goggle.uptiltDeg);
    this.gogCam.position.set(g.position.x, g.position.y, g.position.z);
    this.gogCam.quaternion.set(g.q.x, g.q.y, g.q.z, g.q.w);
    const aspect = fit(this.goggle, this.gogCam);
    this.gogCam.aspect = aspect;
    this.gogCam.fov = verticalFov(goggle.fovDeg, aspect);
    this.gogCam.updateProjectionMatrix();
    this.goggle.render(this.scene, this.gogCam);
  }

  /** Index of the trail sample nearest to a screen point in the external view (within maxPx), or null. */
  pickTrail(clientX: number, clientY: number, samples: readonly FlightSample[], maxPx = 14): number | null {
    const rect = this.ext.domElement.getBoundingClientRect();
    const v = new THREE.Vector3();
    const stride = Math.max(1, Math.floor(samples.length / 4000));
    let best: number | null = null;
    let bestD = maxPx * maxPx;
    for (let i = 0; i < samples.length; i += stride) {
      const p = samples[i]!.state.pos;
      v.set(p.x, p.y, p.z).project(this.extCam);
      if (v.z > 1) continue; // behind the camera
      const dx = ((v.x + 1) / 2) * rect.width - (clientX - rect.left);
      const dy = ((1 - v.y) / 2) * rect.height - (clientY - rect.top);
      if (dx * dx + dy * dy < bestD) {
        bestD = dx * dx + dy * dy;
        best = i;
      }
    }
    return best;
  }
}
