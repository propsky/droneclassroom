import { describe, expect, it } from 'vitest';
import { DEFAULT_DRONE, hoverThrottle, thrustN, GRAVITY } from '../src/config/drone';
import { droneFromSetup, setupOf, topSpeedMs } from '../src/config/drone-setup';
import { setLang } from '../src/i18n/i18n';
import { windAt } from '../src/physics/wind';
import { step } from '../src/physics/step';
import { ARENAS } from '../src/physics/arena';
import { airborneAt } from '../src/physics/state';
import { IDENTITY } from '../src/math/quat';
import { vec3 } from '../src/math/vec3';
import type { DroneSpec } from '../src/config/drone';

const close = (a: number, b: number, tol = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(tol);

describe('airframe from what a pilot knows', () => {
  it('the default 5" converts to the four numbers and back to exactly the same physics', () => {
    const s = setupOf(DEFAULT_DRONE);
    close(s.massG, 650, 1e-6);
    close(s.hoverPercent, hoverThrottle(DEFAULT_DRONE) * 100);
    const d = droneFromSetup(s) as DroneSpec;
    for (const k of ['massKg', 'motorThrustKgf', 'thrustExponent', 'linearDrag', 'dragCoeff'] as const) close(d[k], DEFAULT_DRONE[k], 1e-9);
  });

  it('a 28 g whoop with T/W 3.2 hovering at 40 %: the craft hovers at 40 % and tops out at the given speed', () => {
    const d = droneFromSetup({ massG: 28, thrustToWeight: 3.2, hoverPercent: 40, topSpeedKmh: 40 }) as DroneSpec;
    close(thrustN(d, 0.4), 0.028 * GRAVITY, 1e-9);
    close(thrustN(d, 1) / (0.028 * GRAVITY), 3.2, 1e-9);
    close(topSpeedMs(d) * 3.6, 40, 1e-6);
  });

  it('says why a setup cannot fly', () => {
    setLang('zh-TW');
    expect(droneFromSetup({ massG: 650, thrustToWeight: 1.2, hoverPercent: 33, topSpeedKmh: 140 })).toContain('推重比');
    expect(droneFromSetup({ massG: 650, thrustToWeight: 9, hoverPercent: 85, topSpeedKmh: 140 })).toContain('懸停油門和推重比對不上');
    expect(droneFromSetup({ massG: 650, thrustToWeight: 2, hoverPercent: 70, topSpeedKmh: 290 })).toContain('極速太高');
  });
});

describe('wind', () => {
  it('blows from where it is set, and gusts repeat exactly', () => {
    expect(windAt({ speed: 2, from: 'head', gust: false }, 0)).toEqual(vec3(0, 0, 2)); // from ahead: towards the pilot (+z)
    expect(windAt({ speed: 2, from: 'left', gust: false }, 0)).toEqual(vec3(2, 0, 0));
    const g = { speed: 4, from: 'right', gust: true } as const;
    expect(windAt(g, 1234)).toEqual(windAt(g, 1234));
    expect(windAt(g, 0).x).not.toBe(windAt(g, 2000).x);
  });

  it('a craft hovering in a side wind drifts downwind; in still air it stays', () => {
    const fly = (air?: ReturnType<typeof windAt>) => {
      let s = airborneAt(vec3(15, 5, 45), IDENTITY, vec3(0, 0, 0)); // 起飛點上空，旁邊沒有樹
      const cmd = { rateTarget: vec3(0, 0, 0), thrust: DEFAULT_DRONE.massKg * GRAVITY };
      for (let i = 0; i < 1000; i++) s = step(s, cmd, DEFAULT_DRONE, ARENAS.grass, 0.002, air); // 2 s
      return { ...s.pos, x: s.pos.x - 15 };
    };
    expect(Math.abs(fly().x)).toBeLessThan(1e-9);
    expect(fly(windAt({ speed: 4, from: 'left', gust: false }, 0)).x).toBeGreaterThan(0.3);
  });
});

describe('where the wind blows, and saved settings', () => {
  it('only on the open field, and never in a demo', async () => {
    const { windFor } = await import('../src/training/training-run');
    const { skillById } = await import('../src/skills/catalog');
    const wind = { speed: 4, from: 'left', gust: true } as const;
    const hover = skillById('hover');
    expect(windFor({ wind, arena: ARENAS.grass, mode: 'practice', skill: hover })).toEqual(wind);
    expect(windFor({ wind, arena: ARENAS.grass, mode: 'demo', skill: null })).toEqual(wind); // free flight
    expect(windFor({ wind, arena: ARENAS.grass, mode: 'demo', skill: hover })).toBeUndefined();
    expect(windFor({ wind, arena: ARENAS.dome, mode: 'practice', skill: hover })).toBeUndefined();
    expect(windFor({ wind: { ...wind, speed: 0 }, arena: ARENAS.grass, mode: 'practice', skill: hover })).toBeUndefined();
  });

  it('a settings file from before airframes and wind loads with the defaults; a bad airframe is refused', async () => {
    const { DEFAULT_SETTINGS, validateSettings, activeDrone } = await import('../src/config/settings');
    const { drone: _d, wind: _w, ...old } = DEFAULT_SETTINGS;
    const loaded = validateSettings(JSON.parse(JSON.stringify(old)));
    expect(typeof loaded).not.toBe('string');
    expect(loaded).toMatchObject({ drone: null, wind: { speed: 1, from: 'head', gust: false } });
    expect(activeDrone(DEFAULT_SETTINGS)).toBe(DEFAULT_DRONE);
    setLang('zh-TW');
    expect(validateSettings({ ...DEFAULT_SETTINGS, drone: { massG: 650, thrustToWeight: 9, hoverPercent: 85, topSpeedKmh: 140 } })).toContain('懸停油門');
  });
});
