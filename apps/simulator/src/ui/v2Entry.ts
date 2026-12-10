// V2「FPV 動作教練」入口：選關選單的「V2」分頁列出所有招式，點了在同一頁全螢幕打開（apps/fpv，
// 移植自 AdisonStudio/fpv-trainer，MIT；畫面已改寫成 Babylon.js）。
//
// V2 是獨立的網頁（自己的場景、物理、遙控器設定），用同網域的 iframe 內嵌：房間連線、目前關卡都留著，
// 關掉就回到原本的關卡。V2 不載入現有關卡、不寫模擬器的進度；它的招式清單與進度是 V2 自己的：
// 清單讀 /v2/skills.json（V2 產生），進度讀 V2 存在同網域 localStorage 的 fpv-trainer.progress。
// 正式站由 build:pages 把它放在 /v2/；開發時模擬器的 Vite 把 /v2/ 轉到 V2 的開發伺服器（5176）。
import { iconHtml } from './icons';

/** V2 的網址（跟著模擬器的 BASE_URL）。 */
export function v2Url(base: string): string {
  return `${base.endsWith('/') ? base : `${base}/`}v2/`;
}

export const currentV2Url = (): string => v2Url(import.meta.env.BASE_URL);

/** 打開某個招式（null＝自由飛行）的內嵌網址；選了招式就直接開始播示範（start=1）。 */
export function v2SkillUrl(base: string, skill: string | null): string {
  const p = new URLSearchParams({ embed: '1', lang: 'zh-TW' });
  if (skill) {
    p.set('skill', skill);
    p.set('start', '1');
  }
  return `${base}?${p.toString()}`;
}

export interface V2Skill {
  id: string;
  name: string;
  desc: string;
  sides: boolean;
}
export interface V2Level {
  level: number;
  name: string;
  skills: V2Skill[];
}

const str = (v: unknown): v is string => typeof v === 'string';

/** /v2/skills.json → 招式分級清單；格式不對就回 null（選單改顯示「無法載入」）。 */
export function parseV2Skills(raw: unknown): V2Level[] | null {
  if (typeof raw !== 'object' || raw === null || (raw as { version?: unknown }).version !== 1) return null;
  const levels = (raw as { levels?: unknown }).levels;
  if (!Array.isArray(levels)) return null;
  const out: V2Level[] = [];
  for (const l of levels as unknown[]) {
    const lv = l as Partial<V2Level>;
    if (typeof lv.level !== 'number' || !str(lv.name) || !Array.isArray(lv.skills)) return null;
    const skills = (lv.skills as unknown[]).filter((s): s is V2Skill => {
      const x = s as Partial<V2Skill>;
      return str(x.id) && str(x.name) && str(x.desc) && typeof x.sides === 'boolean';
    });
    out.push({ level: lv.level, name: lv.name, skills });
  }
  return out;
}

let skillsPromise: Promise<V2Level[] | null> | null = null;

/** 招式清單（只抓一次；失敗下次再試）。 */
export function loadV2Skills(): Promise<V2Level[] | null> {
  skillsPromise ??= fetch(`${currentV2Url()}skills.json`, { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .then(parseV2Skills)
    .catch((e: unknown) => {
      console.warn('V2 招式清單載入失敗', e);
      return null;
    })
    .then((list) => {
      if (!list) skillsPromise = null;
      return list;
    });
  return skillsPromise;
}

/** V2 的進度存放位置（apps/fpv/src/training/progress.ts 的 PROGRESS_KEY）。 */
export const V2_PROGRESS_KEY = 'fpv-trainer.progress';

/**
 * 已通過的招式：V2 依「招式/邊/飛控模式」分開記，任一飛控模式通過就算；
 * 有左右邊的招式要兩邊都通過才打勾。
 */
export function passedV2Skills(raw: string | null, sided: ReadonlySet<string> = new Set()): Set<string> {
  const out = new Set<string>();
  if (!raw) return out;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return out;
  }
  if (typeof data !== 'object' || data === null) return out;
  const sides = new Map<string, Set<string>>();
  for (const [key, v] of Object.entries(data as Record<string, unknown>)) {
    if (typeof v !== 'object' || v === null || (v as { passed?: unknown }).passed !== true) continue;
    const [id, side] = key.split('/');
    if (!id) continue;
    if (!sided.has(id)) out.add(id);
    else if (side) {
      let s = sides.get(id);
      if (!s) sides.set(id, (s = new Set()));
      s.add(side);
    }
  }
  for (const [id, s] of sides) if (s.size >= 2) out.add(id);
  return out;
}

export function readV2Progress(sided: ReadonlySet<string>): Set<string> {
  try {
    return passedV2Skills(localStorage.getItem(V2_PROGRESS_KEY), sided);
  } catch {
    return new Set();
  }
}

/**
 * 選單「V2」分頁的內容：說明＋自由飛行，接著每一級一個標題、底下每個招式一顆按鈕。
 * 按鈕沿用 .level-btn 外觀（搖桿選單也能選到），用 data-v2-skill 而不是 data-level，
 * 所以模擬器的進度勾勾和授權鎖不會套到它們。
 */
export function buildV2List(levels: V2Level[] | null, passed: ReadonlySet<string>, onOpen: (skill: string | null) => void): HTMLElement[] {
  const intro = document.createElement('div');
  intro.className = 'level-v2-intro';
  intro.textContent = '穿越機（FPV）基本功與特技：每招都有示範、分段練習與自由練習，飛完會打分數。需要遙控器或鍵盤。';

  const btn = (id: string | null, text: string, title: string, done: boolean): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'level-btn level-v2-btn';
    if (id) b.dataset['v2Skill'] = id;
    else {
      b.id = 'level-v2-open';
      b.insertAdjacentHTML('beforeend', iconHtml('map'));
    }
    const label = document.createElement('span');
    label.textContent = text;
    b.appendChild(label);
    if (done) b.insertAdjacentHTML('beforeend', `<span class="lvl-check">${iconHtml('check', 14)}</span>`);
    b.classList.toggle('completed', done);
    b.title = done ? `${title}（已通過）` : title;
    b.addEventListener('click', () => onOpen(id));
    return b;
  };

  const out: HTMLElement[] = [intro, btn(null, '自由飛行', '不選招式，自由飛（三種場地、可看軌跡回放）', false)];
  if (!levels) {
    const err = document.createElement('div');
    err.className = 'level-v2-intro';
    err.textContent = '招式清單暫時無法載入（離線或伺服器忙碌），仍可先自由飛行。';
    out.push(err);
    return out;
  }
  for (const lv of levels) {
    const title = document.createElement('div');
    title.className = 'level-chapter-title level-v2-title';
    const done = lv.skills.filter((s) => passed.has(s.id)).length;
    title.textContent = `Lv${lv.level} · ${lv.name}（${done}/${lv.skills.length}）`;
    out.push(title);
    for (const s of lv.skills) out.push(btn(s.id, s.name, s.desc + (s.sides ? '（左右兩邊都要通過）' : ''), passed.has(s.id)));
  }
  return out;
}
