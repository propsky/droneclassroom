import { describe, expect, it } from 'vitest';
import { DEFAULT_DRONE } from '../src/config/drone';
import { add, scale, vec3, type Vec3 } from '../src/math/vec3';
import { ARENAS } from '../src/physics/arena';
import { FIGURE8, onHill, roadDistance } from '../src/physics/figure8';
import { contact } from '../src/physics/obstacle-collision';
import { GRASS_OBSTACLES, GRASS_START } from '../src/physics/obstacles';
import { airborneAt, type DroneState } from '../src/physics/state';
import { FIELD_COURSE, GATE_HEIGHT, GATE_WIDTH, gateAxes, gateObstacles, throughGate, withGates, type Gate } from '../src/race/course';
import { bestLap, lapText, RaceTracker } from '../src/race/race';
import { NO_WIND } from '../src/physics/wind';
import { FlightSim } from '../src/sim/flight-sim';
import { InputTimeline } from '../src/sim/input-timeline';
import type { FlightSample } from '../src/sim/sample';
import { raceOn } from '../src/training/training-run';
import { FC } from './helpers';

/** 門開口正中央，往前（+）或往後（−）`along` m。 */
const mid = (g: Gate, along = 0): Vec3 => add(vec3(g.x, g.bottom + GATE_HEIGHT / 2, g.z), scale(gateAxes(g).dir, along));

const sample = (t: number, pos: Vec3, over: Partial<DroneState> = {}): FlightSample =>
  ({ t, state: { ...airborneAt(pos), ...over } } as unknown as FlightSample);

/** 依序穿過每道門（每道門前後各一個樣本），回傳最後的時間。 */
function lap(tr: RaceTracker, t0: number, dt = 1000, gates = FIELD_COURSE): number {
  let t = t0;
  for (const g of gates) {
    tr.feed(sample((t += dt / 2), mid(g, -1)));
    tr.feed(sample((t += dt / 2), mid(g, 1)));
  }
  return t;
}

describe('CREAFLY：穿門賽道－場地', () => {
  it('每道門附近淨空：不碰樹、氣球、八字路、山丘，離停機坪夠遠', () => {
    for (const g of FIELD_COURSE) {
      for (let along = -8; along <= 8; along += 1) {
        const p = mid(g, along);
        expect(GRASS_OBSTACLES.filter((o) => contact(p, 3, o))).toEqual([]);
      }
      expect(roadDistance(g.x, g.z)).toBeGreaterThan(FIGURE8.roadHalfWidth + 10);
      expect(onHill(g.x, g.z, 5)).toBe(false);
      expect(Math.hypot(g.x - GRASS_START.x, g.z - GRASS_START.z)).toBeGreaterThan(15);
    }
  });

  it('門框撞得到，開口中間穿得過', () => {
    const g = FIELD_COURSE[0]!;
    const frame = gateObstacles(g);
    expect(frame.some((o) => contact(mid(g), DEFAULT_DRONE.wheelbaseMm / 2000, o))).toBe(false);
    const post = add(vec3(g.x, 1, g.z), scale(gateAxes(g).right, GATE_WIDTH / 2 + 0.08));
    expect(frame.some((o) => contact(post, 0.11, o))).toBe(true);
    expect(withGates(ARENAS.grass, FIELD_COURSE).obstacles.length).toBe(ARENAS.grass.obstacles.length + 4 * FIELD_COURSE.length);
  });

  it('只算從正面穿過開口：反方向、從旁邊、從上面飛過都不算', () => {
    const g = FIELD_COURSE[1]!; // 架高的門
    const { right } = gateAxes(g);
    expect(throughGate(mid(g, -1), mid(g, 1), g)).toBe(true);
    expect(throughGate(mid(g, 1), mid(g, -1), g)).toBe(false);
    expect(throughGate(add(mid(g, -1), scale(right, 2)), add(mid(g, 1), scale(right, 2)), g)).toBe(false);
    expect(throughGate(add(mid(g, -1), vec3(0, 1.5, 0)), add(mid(g, 1), vec3(0, 1.5, 0)), g)).toBe(false);
    expect(throughGate(add(mid(g, -1), vec3(0, -1.5, 0)), add(mid(g, 1), vec3(0, -1.5, 0)), g)).toBe(false); // 從底下鑽
  });
});

describe('CREAFLY：穿門賽道－計時', () => {
  it('穿過起終點開始計時；照順序穿完再穿起終點＝一圈；接著下一圈', () => {
    const tr = new RaceTracker(FIELD_COURSE);
    expect(tr.view.lapStart).toBeNull();
    let t = lap(tr, 0); // 第一次穿起終點：開始計時（這一輪不算一圈）
    expect(tr.view.lapStart).toBe(1000);
    expect(tr.view.next).toBe(0);
    t = lap(tr, t, 2000); // 一圈＝第一輪剩下的 4 道（各 1 s）＋這一輪到起終點（2 s）
    expect(tr.view.laps).toEqual([6000]);
    expect(tr.view.event).toMatchObject({ kind: 'lap' });
    lap(tr, t, 1600);
    expect(tr.view.laps).toEqual([6000, 9600]);
    expect(bestLap(tr.view.laps)).toBe(6000);
  });

  it('跳過一道門：之後的門都不算，要回去穿漏掉的那道', () => {
    const tr = new RaceTracker(FIELD_COURSE);
    let t = 0;
    const through = (g: Gate) => { tr.feed(sample((t += 500), mid(g, -1))); tr.feed(sample((t += 500), mid(g, 1))); };
    through(FIELD_COURSE[0]!);
    through(FIELD_COURSE[2]!); // 漏了第 2 道
    expect(tr.view.next).toBe(1);
    through(FIELD_COURSE[1]!);
    expect(tr.view.next).toBe(2);
  });

  it('摔機或落地：這一圈作廢，要再穿起終點重來；完成的圈還在', () => {
    const tr = new RaceTracker(FIELD_COURSE);
    let t = lap(tr, 0);
    t = lap(tr, t);
    tr.feed(sample((t += 100), mid(FIELD_COURSE[1]!, -1)));
    tr.feed(sample((t += 100), vec3(0, 0.11, 0), { crashed: true }));
    expect(tr.view).toMatchObject({ lapStart: null, next: 0, laps: [5000], event: { kind: 'void' } });
  });

  it('圈速文字', () => {
    expect(lapText(12_345)).toBe('12.35');
    expect(lapText(83_456)).toBe('1:23.46');
  });
});

describe('CREAFLY：穿門賽道－整合', () => {
  it('只在空曠草地的自由飛行開', async () => {
    const { skillById } = await import('../src/skills/catalog');
    expect(raceOn({ race: true, skill: null, arena: ARENAS.grass })).toBe(true);
    expect(raceOn({ race: true, skill: null, arena: ARENAS.gym })).toBe(false);
    expect(raceOn({ race: true, skill: skillById('hover'), arena: ARENAS.grass })).toBe(false);
    expect(raceOn({ race: false, skill: null, arena: ARENAS.grass })).toBe(false);
  });

  it('飛行模擬裡撞到門框會墜毀，原因寫門', () => {
    const g = FIELD_COURSE[0]!;
    const post = add(vec3(g.x, 1, g.z), scale(gateAxes(g).right, GATE_WIDTH / 2 + 0.08));
    const sim = new FlightSim({ drone: DEFAULT_DRONE, arena: withGates(ARENAS.grass, FIELD_COURSE), fc: FC, wind: NO_WIND });
    sim.reset(sim.settings, airborneAt(add(post, vec3(0, 0, 3)), undefined, vec3(0, 0, -8)));
    sim.advanceTo(800, new InputTimeline([{ t: 0, roll: 0, pitch: 0, yaw: 0, throttle: 0.5, arm: true, mode: 'acro' }]));
    expect(sim.latest.state.crashed).toBe(true);
    expect(sim.latest.state.crashReason).toContain('賽道的門');
  });

  it('Session：開賽道時計時器跟著每個物理步跑；重來就清掉', async () => {
    const { Session } = await import('../src/training/session');
    const s = new Session({ drone: DEFAULT_DRONE, arena: ARENAS.grass, fc: FC, skill: null, mode: 'practice', segment: 'prep', speed: 1, startAltitude: 10, punchThrottle: null, wind: NO_WIND, mistake: null, side: null, race: true });
    expect(s.race).toMatchObject({ gates: FIELD_COURSE.length, next: 0, laps: [] });
    s.configure({ race: false });
    expect(s.race).toBeNull();
  });
});
