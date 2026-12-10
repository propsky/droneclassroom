import { add, dot, scale, sub, vec3, type Vec3 } from '../math/vec3';
import type { Arena } from '../physics/arena';
import type { Obstacle } from '../physics/obstacles';

/**
 * CREAFLY：穿門賽道（空曠草地，自由飛行時可開）。門是撞得到的框（畫面用同一份資料畫，看得到＝撞得到），
 * 照順序從正面穿過開口才算；第 1 道門是起終點，穿過它開始計時、繞一圈再穿過它就是一圈。
 */
export interface Gate {
  x: number;
  z: number;
  /** 前進方向：0＝朝 −Z（起飛時機頭的方向），正值＝往左轉（同偏航） */
  headingDeg: number;
  bottom: number; // m，開口下緣離地
}

export const GATE_WIDTH = 2.5; // m，開口寬（MultiGP 門約 1.5 m；教室用寬一點）
export const GATE_HEIGHT = 2; // m，開口高
export const GATE_TUBE = 0.08; // m，框的管子半徑

/**
 * 繞十字樹一圈（都是左轉），中間第 2 道門架高。避開停機坪、八字路與樹（tests/race.test.ts 檢查）。
 * 一圈約 220 m。
 */
export const FIELD_COURSE: readonly Gate[] = [
  { x: 15, z: 18, headingDeg: 0, bottom: 0.5 }, // 起終點：起飛後正前方
  { x: 15, z: -15, headingDeg: 0, bottom: 3 }, // 高門：灰樹與粉紅樹之間
  { x: 0, z: -46, headingDeg: 90, bottom: 0.5 }, // 藍樹後面往左
  { x: -15, z: 15, headingDeg: 180, bottom: 0.5 }, // 黃樹與灰樹之間往回（再往西是八字路的山坡）
  { x: -5, z: 42, headingDeg: -90, bottom: 0.5 }, // 紅樹後面，轉回起終點
];

/** 門的前進方向與右方（水平單位向量）。 */
export function gateAxes(g: Gate): { dir: Vec3; right: Vec3 } {
  const h = (g.headingDeg * Math.PI) / 180;
  return { dir: vec3(-Math.sin(h), 0, -Math.cos(h)), right: vec3(Math.cos(h), 0, -Math.sin(h)) };
}

/** 框的四根管子：兩根立柱（從地面到開口上緣）、上橫桿、下橫桿。 */
export function gateObstacles(g: Gate): Obstacle[] {
  const { right } = gateAxes(g);
  const base = vec3(g.x, 0, g.z);
  const half = GATE_WIDTH / 2 + GATE_TUBE;
  const top = g.bottom + GATE_HEIGHT + GATE_TUBE;
  const post = (side: number): Obstacle => ({ kind: 'cylinder', center: add(add(base, scale(right, side * half)), vec3(0, top / 2, 0)), axis: vec3(0, 1, 0), radius: GATE_TUBE, halfLength: top / 2, name: 'gate' });
  const bar = (y: number): Obstacle => ({ kind: 'cylinder', center: add(base, vec3(0, y, 0)), axis: right, radius: GATE_TUBE, halfLength: half + GATE_TUBE, name: 'gate' });
  return [post(-1), post(1), bar(top), bar(g.bottom - GATE_TUBE)];
}

/** 從 `from` 飛到 `to`，有沒有從正面穿過門的開口（反方向穿、從框外繞過都不算）。 */
export function throughGate(from: Vec3, to: Vec3, g: Gate): boolean {
  const { dir, right } = gateAxes(g);
  const c = vec3(g.x, 0, g.z);
  const a0 = dot(sub(from, c), dir);
  const a1 = dot(sub(to, c), dir);
  if (!(a0 < 0 && a1 >= 0)) return false;
  const p = add(from, scale(sub(to, from), a0 / (a0 - a1)));
  return Math.abs(dot(sub(p, c), right)) <= GATE_WIDTH / 2 && p.y >= g.bottom && p.y <= g.bottom + GATE_HEIGHT;
}

/** 開著賽道時的場地：多了門框。 */
export const withGates = (arena: Arena, course: readonly Gate[]): Arena => ({ ...arena, obstacles: [...arena.obstacles, ...course.flatMap(gateObstacles)] });
