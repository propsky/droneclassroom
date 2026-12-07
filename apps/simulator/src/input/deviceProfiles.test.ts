import { describe, expect, it } from 'vitest';
import { DeviceProfiles, type KeyValueStore } from './deviceProfiles';

class MemoryStore implements KeyValueStore {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  keys(): string[] {
    return [...this.map.keys()];
  }
}

interface Cfg {
  deadzone: number;
}
const parse = (raw: unknown): Cfg | null =>
  raw && typeof raw === 'object' && typeof (raw as Cfg).deadzone === 'number' ? { deadzone: (raw as Cfg).deadzone } : null;

const RC = 'Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)';
const XBOX = 'Xbox 360 Controller (XInput STANDARD GAMEPAD)';

describe('DeviceProfiles', () => {
  it('每支搖桿各存各的，互不覆蓋', () => {
    const store = new MemoryStore();
    const p = new DeviceProfiles(store, parse);
    p.save(RC, { deadzone: 0.05 });
    p.save(XBOX, { deadzone: 0.2 });
    expect(p.load(RC)).toEqual({ status: 'ok', config: { deadzone: 0.05 } });
    expect(p.load(XBOX)).toEqual({ status: 'ok', config: { deadzone: 0.2 } });
  });

  it('沒存過回傳 none；空 id 不讀不寫', () => {
    const store = new MemoryStore();
    const p = new DeviceProfiles(store, parse);
    expect(p.load(RC)).toEqual({ status: 'none' });
    p.save('', { deadzone: 0.1 });
    expect(store.length).toBe(0);
    expect(p.load('')).toEqual({ status: 'none' });
  });

  it('key 是固定前綴加原始 id，和舊的單一存檔（.invalid 備份）不衝突', () => {
    expect(DeviceProfiles.key(RC)).toBe(`creafly_gamepad_calib:${RC}`);
    expect(DeviceProfiles.key(RC).startsWith('creafly_gamepad_calib.')).toBe(false);
  });

  it('讀不懂時另存原文、不刪原資料', () => {
    const store = new MemoryStore();
    const p = new DeviceProfiles(store, parse);
    store.setItem(DeviceProfiles.key(RC), '{oops');
    const r = p.load(RC);
    expect(r.status).toBe('invalid');
    if (r.status === 'invalid') expect(store.getItem(r.backupKey)).toBe('{oops');
    expect(store.getItem(DeviceProfiles.key(RC))).toBe('{oops');

    store.setItem(DeviceProfiles.key(XBOX), JSON.stringify({ wrong: true }));
    expect(p.load(XBOX).status).toBe('invalid');
  });

  it('clearAll 只刪各搖桿的設定，留下舊的單一存檔、其他資料與讀不懂的備份', () => {
    const store = new MemoryStore();
    const p = new DeviceProfiles(store, parse);
    p.save(RC, { deadzone: 0.05 });
    p.save(XBOX, { deadzone: 0.2 });
    store.setItem(DeviceProfiles.key('Broken pad') + '.invalid', '{oops');
    store.setItem('creafly_gamepad_calib', '{}');
    store.setItem('creafly_gamepad_calib.invalid', '{old');
    store.setItem('creafly_sfx_muted', '1');
    expect(p.clearAll()).toBe(2);
    expect(store.keys().sort()).toEqual(
      [
        'creafly_gamepad_calib',
        'creafly_gamepad_calib.invalid',
        'creafly_gamepad_calib:Broken pad.invalid',
        'creafly_sfx_muted',
      ].sort(),
    );
  });
});
