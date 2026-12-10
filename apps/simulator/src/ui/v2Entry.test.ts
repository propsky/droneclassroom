import { describe, expect, it } from 'vitest';
import { parseV2Skills, passedV2Skills, v2SkillUrl, v2Url } from './v2Entry';

describe('V2 入口網址', () => {
  it('跟著模擬器的 BASE_URL 放在 /v2/（開發時也一樣，由 Vite 轉給 V2 的開發伺服器）', () => {
    expect(v2Url('/')).toBe('/v2/');
    expect(v2Url('/creafly/')).toBe('/creafly/v2/');
    expect(v2Url('/creafly')).toBe('/creafly/v2/');
  });

  it('內嵌網址帶 embed=1、繁中；選了招式才帶 skill，並直接開始', () => {
    expect(v2SkillUrl('/v2/', null)).toBe('/v2/?embed=1&lang=zh-TW');
    expect(v2SkillUrl('/v2/', 'matty-flip')).toBe('/v2/?embed=1&lang=zh-TW&skill=matty-flip&start=1');
  });
});

describe('V2 招式清單（/v2/skills.json）', () => {
  it('讀得懂 V2 產生的格式；壞掉的項目略過、整份不對就回 null', () => {
    const ok = parseV2Skills({
      version: 1,
      levels: [{ level: 1, name: '基本功', skills: [{ id: 'hover', name: '懸停定點', desc: '…', sides: false }, { id: 3 }] }],
    });
    expect(ok).toEqual([{ level: 1, name: '基本功', skills: [{ id: 'hover', name: '懸停定點', desc: '…', sides: false }] }]);
    expect(parseV2Skills(null)).toBeNull();
    expect(parseV2Skills({ version: 2, levels: [] })).toBeNull();
    expect(parseV2Skills({ version: 1, levels: [{ level: 'x' }] })).toBeNull();
  });
});

describe('V2 進度（V2 存在同網域的 fpv-trainer.progress）', () => {
  const pass = { recent: [true, true, true], passed: true };
  const fail = { recent: [false], passed: false };

  it('任一飛控模式通過就打勾；沒通過、壞掉的資料不算', () => {
    const raw = JSON.stringify({ 'hover//angle': pass, 'line//acro': fail, 'backflip//acro': pass, junk: 3 });
    expect([...passedV2Skills(raw)].sort()).toEqual(['backflip', 'hover']);
    expect(passedV2Skills(null).size).toBe(0);
    expect(passedV2Skills('{bad').size).toBe(0);
  });

  it('有左右邊的招式要兩邊都通過', () => {
    const sided = new Set(['roll']);
    expect(passedV2Skills(JSON.stringify({ 'roll/right/acro': pass }), sided).has('roll')).toBe(false);
    expect(passedV2Skills(JSON.stringify({ 'roll/right/acro': pass, 'roll/left/angle': pass }), sided).has('roll')).toBe(true);
  });
});
