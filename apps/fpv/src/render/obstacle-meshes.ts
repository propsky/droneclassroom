import { Color4, Mesh, MeshBuilder, Quaternion, TransformNode, Vector3, type Scene } from '@babylonjs/core';
import { BASKET, type Balloon, type Drum } from '../physics/obstacles';
import { lit, srgb } from './bjs';
import { canvas, canvasTexture } from './textures';

function stripes(scene: Scene, colors: readonly string[]) {
  const [c, ctx] = canvas(128, 4);
  const n = 12; // vertical gores around the envelope
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colors[i % colors.length]!;
    ctx.fillRect((i * c.width) / n, 0, c.width / n + 1, c.height);
  }
  return canvasTexture(scene, 'balloon-stripes', c);
}

/** Striped envelope (the collision sphere), ropes and a basket hanging below. */
export function buildBalloon(scene: Scene, b: Balloon): { root: TransformNode; meshes: Mesh[] } {
  const root = new TransformNode('balloon', scene);
  const envelope = MeshBuilder.CreateSphere('envelope', { diameter: 2 * b.radius, segments: 24 }, scene);
  envelope.material = lit(scene, 'envelope', { map: stripes(scene, b.colors), roughness: 0.6 });
  const basketY = -b.radius - BASKET.drop - BASKET.size / 2;
  const basket = MeshBuilder.CreateBox('basket', { size: BASKET.size }, scene);
  basket.position.y = basketY;
  basket.material = lit(scene, 'basket', { color: '#8b5a2b' });
  const h = BASKET.size / 2;
  const ropes: Vector3[][] = [];
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
    ropes.push([new Vector3(sx * b.radius * 0.35, -b.radius * 0.94, sz * b.radius * 0.35), new Vector3(sx * h, basketY + h, sz * h)]);
  }
  const lines = MeshBuilder.CreateLineSystem('ropes', { lines: ropes }, scene);
  lines.color = srgb('#3a3a3a');
  for (const m of [envelope, basket, lines]) m.parent = root;
  root.position.set(b.center.x, b.center.y, b.center.z);
  return { root, meshes: [envelope, basket] };
}

/** Red drum with white ends, oriented along its axis (standing or lying). */
export function buildDrum(scene: Scene, d: Drum): Mesh {
  const red = srgb('#c62828').toLinearSpace();
  const white = srgb('#f1f1f1').toLinearSpace();
  const mesh = MeshBuilder.CreateCylinder('drum', {
    diameter: 2 * d.radius,
    height: d.height,
    tessellation: 48,
    faceColors: [new Color4(white.r, white.g, white.b, 1), new Color4(red.r, red.g, red.b, 1), new Color4(white.r, white.g, white.b, 1)],
  }, scene);
  mesh.material = lit(scene, 'drum', { roughness: 0.5 });
  mesh.rotationQuaternion = new Quaternion();
  Quaternion.FromUnitVectorsToRef(new Vector3(0, 1, 0), new Vector3(d.axis.x, d.axis.y, d.axis.z), mesh.rotationQuaternion);
  mesh.position.set(d.center.x, d.center.y, d.center.z);
  return mesh;
}
