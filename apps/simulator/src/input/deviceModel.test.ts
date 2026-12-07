import { describe, expect, it } from 'vitest';
import { DeviceModel } from './deviceModel';

describe('DeviceModel.modelOf', () => {
  it('Chrome / Edge 格式讀出 vendor:product', () => {
    expect(DeviceModel.modelOf('Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)')).toBe('1209:4f54');
  });

  it('Chrome 標準手把格式（括號內有 STANDARD GAMEPAD）也讀得到', () => {
    expect(DeviceModel.modelOf('Xbox 360 Controller (STANDARD GAMEPAD Vendor: 045e Product: 028e)')).toBe(
      '045e:028e',
    );
  });

  it('Firefox 格式讀得到，不補 0 的也補成 4 位、轉小寫', () => {
    expect(DeviceModel.modelOf('1209-4f54-Radiomaster Pocket Joystick')).toBe('1209:4f54');
    expect(DeviceModel.modelOf('45e-28E-Microsoft X-Box 360 pad')).toBe('045e:028e');
  });

  it('Safari 只有名稱、或空字串時回傳 null', () => {
    expect(DeviceModel.modelOf('Xbox Wireless Controller')).toBeNull();
    expect(DeviceModel.modelOf('Xbox 360 Controller (XInput STANDARD GAMEPAD)')).toBeNull();
    expect(DeviceModel.modelOf('')).toBeNull();
  });
});

describe('DeviceModel.displayName', () => {
  it('去掉 Chrome 結尾的 USB 代碼', () => {
    expect(DeviceModel.displayName('Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)')).toBe(
      'Radiomaster Pocket Joystick',
    );
    expect(DeviceModel.displayName('Xbox 360 Controller (STANDARD GAMEPAD Vendor: 045e Product: 028e)')).toBe(
      'Xbox 360 Controller',
    );
  });

  it('去掉 Firefox 開頭的 USB 代碼', () => {
    expect(DeviceModel.displayName('1209-4f54-Radiomaster Pocket Joystick')).toBe('Radiomaster Pocket Joystick');
  });

  it('沒有型號的名稱原樣保留（不動其他括號）', () => {
    expect(DeviceModel.displayName('Xbox 360 Controller (XInput STANDARD GAMEPAD)')).toBe(
      'Xbox 360 Controller (XInput STANDARD GAMEPAD)',
    );
    expect(DeviceModel.displayName('Fake Gamepad (?fakepad=1)')).toBe('Fake Gamepad (?fakepad=1)');
  });

  it('整串都是代碼時退回原 id，不顯示空白', () => {
    expect(DeviceModel.displayName('(Vendor: 1209 Product: 4f54)')).toBe('(Vendor: 1209 Product: 4f54)');
  });
});
