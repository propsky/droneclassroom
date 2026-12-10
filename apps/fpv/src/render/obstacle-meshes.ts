import * as THREE from 'three';
import { BASKET, type Balloon, type Drum } from '../physics/obstacles';

function stripes(colors: readonly string[]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 4;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  const n = 12; // vertical gores around the envelope
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colors[i % colors.length]!;
    ctx.fillRect((i * c.width) / n, 0, c.width / n + 1, c.height);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Striped envelope (the collision sphere), ropes and a basket hanging below. */
export function buildBalloon(b: Balloon): THREE.Group {
  const g = new THREE.Group();
  const envelope = new THREE.Mesh(new THREE.SphereGeometry(b.radius, 32, 20), new THREE.MeshLambertMaterial({ map: stripes(b.colors) }));
  const basketY = -b.radius - BASKET.drop - BASKET.size / 2;
  const basket = new THREE.Mesh(new THREE.BoxGeometry(BASKET.size, BASKET.size, BASKET.size), new THREE.MeshLambertMaterial({ color: '#8b5a2b' }));
  basket.position.y = basketY;
  const ropes: THREE.Vector3[] = [];
  const h = BASKET.size / 2;
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
    ropes.push(new THREE.Vector3(sx * b.radius * 0.35, -b.radius * 0.94, sz * b.radius * 0.35), new THREE.Vector3(sx * h, basketY + h, sz * h));
  }
  const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ropes), new THREE.LineBasicMaterial({ color: '#3a3a3a' }));
  g.add(envelope, basket, lines);
  g.position.set(b.center.x, b.center.y, b.center.z);
  return g;
}

/** Red drum with white ends, oriented along its axis (standing or lying). */
export function buildDrum(d: Drum): THREE.Mesh {
  const side = new THREE.MeshLambertMaterial({ color: '#c62828' });
  const end = new THREE.MeshLambertMaterial({ color: '#f1f1f1' });
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(d.radius, d.radius, d.height, 48), [side, end, end]);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(d.axis.x, d.axis.y, d.axis.z));
  mesh.position.set(d.center.x, d.center.y, d.center.z);
  return mesh;
}
