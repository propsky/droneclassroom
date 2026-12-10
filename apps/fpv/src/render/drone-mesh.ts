import * as THREE from 'three';
import { DEFAULT_DRONE } from '../config/drone';

export const DRONE_LAYER = 1; // external cameras see it; the goggle camera does not

/** Simple 5" quad in the body frame: +Y up, −Z forward (red camera / nose). */
export function buildDrone(): THREE.Group {
  const group = new THREE.Group();
  const span = DEFAULT_DRONE.wheelbaseMm / 1000;
  const propR = (DEFAULT_DRONE.propInch * 0.0254) / 2;
  const dark = new THREE.MeshLambertMaterial({ color: '#25282d' });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.035, 0.13), dark);
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.01, 0.11), new THREE.MeshLambertMaterial({ color: '#2a7de1' }));
  top.position.y = 0.022;
  const cam = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.025, 0.02), new THREE.MeshLambertMaterial({ color: '#e53935' }));
  cam.position.set(0, 0.005, -0.075);
  const tail = new THREE.Mesh(new THREE.SphereGeometry(0.01), new THREE.MeshBasicMaterial({ color: '#7cff6b' }));
  tail.position.set(0, 0.01, 0.07);
  group.add(body, top, cam, tail);
  const propMat = new THREE.MeshBasicMaterial({ color: '#d0d4da', transparent: true, opacity: 0.35, side: THREE.DoubleSide });
  const frontProp = new THREE.MeshBasicMaterial({ color: '#ff8a80', transparent: true, opacity: 0.45, side: THREE.DoubleSide });
  for (const [sx, sz] of [[1, -1], [-1, -1], [1, 1], [-1, 1]] as const) {
    const x = (sx * span) / 2 / Math.SQRT2;
    const z = (sz * span) / 2 / Math.SQRT2;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.008, span / 2), dark);
    arm.position.set(x / 2, 0, z / 2);
    arm.rotation.y = Math.atan2(x, z);
    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.02, 12), dark);
    motor.position.set(x, 0.012, z);
    const prop = new THREE.Mesh(new THREE.CircleGeometry(propR, 24), sz < 0 ? frontProp : propMat);
    prop.rotation.x = -Math.PI / 2;
    prop.position.set(x, 0.024, z);
    group.add(arm, motor, prop);
  }
  group.traverse((o) => {
    o.layers.set(DRONE_LAYER);
    if (o instanceof THREE.Mesh && !o.material.transparent) o.castShadow = true; // frame, motors, camera; not the prop discs
  });
  return group;
}
