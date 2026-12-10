import { describe, expect, it } from 'vitest';
import { V2_DEV_PORT, v2Url } from './v2Entry';

describe('V2 入口網址', () => {
  it('正式站：模擬器在根目錄 → /v2/', () => {
    expect(v2Url({ dev: false, base: '/', protocol: 'https:', hostname: 'sim.example' })).toBe('/v2/');
  });

  it('正式站放在子路徑：跟著 BASE_URL，少了結尾斜線也補上', () => {
    expect(v2Url({ dev: false, base: '/creafly/', protocol: 'https:', hostname: 'x' })).toBe('/creafly/v2/');
    expect(v2Url({ dev: false, base: '/creafly', protocol: 'https:', hostname: 'x' })).toBe('/creafly/v2/');
  });

  it('開發時連到同一台機器的 V2 開發伺服器（區網 IP 也一樣）', () => {
    expect(v2Url({ dev: true, base: '/', protocol: 'http:', hostname: '192.168.1.20' })).toBe(
      `http://192.168.1.20:${V2_DEV_PORT}/`,
    );
  });
});
