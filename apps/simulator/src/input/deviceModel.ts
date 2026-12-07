// 從瀏覽器的 Gamepad.id 讀出 USB 型號與給人看的名稱（純函式，零 DOM）。
// 做法參考 fpv-trainer src/input/device-model.ts（MIT，Copyright (c) 2026 Adison Wu），本專案重寫。
//
// 各瀏覽器的 id 格式：
// - Chrome / Edge："Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)"，
//   也可能是 "Xbox 360 Controller (STANDARD GAMEPAD Vendor: 045e Product: 028e)"
// - Firefox："1209-4f54-Radiomaster Pocket Joystick"（部分平台不補 0，例如 "45e-28e-…"）
// - Safari：只有名稱，沒有型號 → modelOf 回傳 null
// 同一套韌體的遙控器常共用同一組型號（EdgeTX / OpenTX 多半是 1209:4f54），
// 所以型號只用來顯示與診斷，不能當成「同一支遙控器」的依據。

const CHROME_MODEL = /Vendor:\s*([0-9a-f]{1,4})\s+Product:\s*([0-9a-f]{1,4})/i;
const FIREFOX_MODEL = /^([0-9a-f]{1,4})-([0-9a-f]{1,4})-/i;
const CHROME_SUFFIX = /\s*\((?:[^()]*\s)?Vendor:\s*[0-9a-f]+\s+Product:\s*[0-9a-f]+\)\s*$/i;

export class DeviceModel {
  /** USB vendor:product，小寫 4 位 hex（"1209:4f54"）；id 裡沒有型號時回傳 null */
  static modelOf(id: string): string | null {
    const m = CHROME_MODEL.exec(id) ?? FIREFOX_MODEL.exec(id);
    if (!m || m[1] === undefined || m[2] === undefined) return null;
    const hex = (s: string): string => s.toLowerCase().padStart(4, '0');
    return `${hex(m[1])}:${hex(m[2])}`;
  }

  /** 去掉 USB 代碼後的名稱；去完變空字串時退回原本的 id */
  static displayName(id: string): string {
    const name = id.replace(CHROME_SUFFIX, '').replace(FIREFOX_MODEL, '').trim();
    return name || id.trim();
  }
}
