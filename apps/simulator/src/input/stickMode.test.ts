import { describe, expect, it } from 'vitest';
import { StickModePreference } from './stickMode';

class MemoryStore {
  data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

describe('StickModePreference', () => {
  it('預設 Mode 2；只認 1、2、3', () => {
    expect(StickModePreference.read(new MemoryStore())).toBe(2);
    expect(StickModePreference.read(null)).toBe(2);
    for (const bad of ['', '4', '0', 'abc', '2.5', null, undefined, {}]) {
      expect(StickModePreference.parse(bad)).toBe(2);
    }
    expect(StickModePreference.parse('1')).toBe(1);
    expect(StickModePreference.parse(' 3 ')).toBe(3);
    expect(StickModePreference.parse(3)).toBe(3);
  });

  it('寫入後讀得回來；儲存失敗不丟例外', () => {
    const store = new MemoryStore();
    StickModePreference.write(store, 3);
    expect(store.getItem(StickModePreference.STORAGE_KEY)).toBe('3');
    expect(StickModePreference.read(store)).toBe(3);
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(() => StickModePreference.write(broken, 1)).not.toThrow();
    expect(StickModePreference.read(broken)).toBe(2);
  });

  it('Mode 2 的手把預設和原本的 Mode 2 猜測、全新設定完全相同', () => {
    expect(StickModePreference.gamepadAxes(2)).toEqual({ throttle: 1, pitch: 3, yaw: 0, roll: 2 });
    expect(StickModePreference.summary(2)).toBe('左手油門／偏航，右手俯仰／橫滾');
  });

  it('Mode 1 日本手、Mode 3 中國手', () => {
    expect(StickModePreference.gamepadAxes(1)).toEqual({ throttle: 3, pitch: 1, yaw: 0, roll: 2 });
    expect(StickModePreference.summary(1)).toBe('左手俯仰／偏航，右手油門／橫滾');
    expect(StickModePreference.gamepadAxes(3)).toEqual({ throttle: 3, pitch: 1, yaw: 2, roll: 0 });
    expect(StickModePreference.summary(3)).toBe('左手俯仰／橫滾，右手油門／偏航');
    expect(StickModePreference.label(1)).toBe('Mode 1（日本手）');
    expect(StickModePreference.label(3)).toBe('Mode 3（中國手）');
  });

  it('每種握法四個功能剛好佔滿兩手兩個方向，手把四根軸不重複', () => {
    for (const mode of StickModePreference.ALL) {
      const places = (['throttle', 'yaw', 'pitch', 'roll'] as const).map((fn) => StickModePreference.placeText(mode, fn));
      expect(new Set(places).size).toBe(4);
      expect(new Set(Object.values(StickModePreference.gamepadAxes(mode)))).toEqual(new Set([0, 1, 2, 3]));
    }
  });

  it('認得出設定是哪一種握法的手把預設；遙控器、自訂回傳 null', () => {
    expect(StickModePreference.matchGamepadAxes({ throttle: 1, pitch: 3, yaw: 0, roll: 2 })).toBe(2);
    expect(StickModePreference.matchGamepadAxes({ throttle: 3, pitch: 1, yaw: 0, roll: 2 })).toBe(1);
    expect(StickModePreference.matchGamepadAxes({ throttle: 2, pitch: 1, yaw: 3, roll: 0 })).toBeNull();
  });

  it('操作說明：BLE 固定 Mode 2；手把預設照實際對應；其他照學生選的', () => {
    const custom = { throttle: 2, pitch: 1, yaw: 3, roll: 0 };
    expect(StickModePreference.forHelp({ gamepad: false, ble: true, axes: custom, preferred: 3 })).toBe(2);
    expect(
      StickModePreference.forHelp({ gamepad: true, ble: false, axes: StickModePreference.gamepadAxes(1), preferred: 3 }),
    ).toBe(1);
    expect(StickModePreference.forHelp({ gamepad: true, ble: false, axes: custom, preferred: 3 })).toBe(3);
  });

  it('說明卡的搖桿列：Mode 2 和原本 HTML 一樣三列；Mode 1 前後左右分兩手', () => {
    expect(StickModePreference.helpRows(2)).toEqual([
      { key: '左桿 ↕', fn: 'throttle' },
      { key: '左桿 ↔', fn: 'yaw' },
      { key: '右桿', fn: 'move' },
    ]);
    expect(StickModePreference.helpRows(1)).toEqual([
      { key: '右桿 ↕', fn: 'throttle' },
      { key: '左桿 ↔', fn: 'yaw' },
      { key: '左桿 ↕', fn: 'pitch' },
      { key: '右桿 ↔', fn: 'roll' },
    ]);
    expect(StickModePreference.helpRows(3)).toEqual([
      { key: '右桿 ↕', fn: 'throttle' },
      { key: '右桿 ↔', fn: 'yaw' },
      { key: '左桿', fn: 'move' },
    ]);
  });
});
