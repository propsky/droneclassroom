// 首次上手新手引導（B-05）— 逐步導覽 overlay。
// 純 DOM，不碰 core；只在「第一次登入完成」時自動跑一次
// （localStorage 記已看過）。重看入口：頭像下拉「新手引導」或 ?guide=1。
// 高亮做法：一個吸在目標元素上的框，配超大 box-shadow 當半透明遮罩
// （單元素 cutout，免 canvas / 免第三方庫）。
import { bus } from '../core/events';
import { isTouchDevice } from '../input';
import { GuidePlacement, type GuideRect } from './guidePlacement';

const LS_DONE = 'creafly_guide_done_v1';

interface Step {
  /** 目標元素 id（陣列 = 依序取第一個看得到的）；null = 置中卡片（無高亮） */
  target: string | string[] | null;
  title: string;
  body: string;
}

/** 導覽進行中：關卡說明先藏起來，一次只看一件事；導覽結束它就回來 */
const GUIDE_ACTIVE = 'guide-active';

function buildSteps(): Step[] {
  const controlBody = isTouchDevice
    ? '左手搖桿控制升降和轉向，右手控制前後左右。推左桿往上就起飛。接上實體搖桿會自動切換。'
    : '↑ 起飛和升降，W A S D 前後左右，← → 轉機頭。左下的「操作說明」隨時可以看，會飛了它會自己收起來。';
  return [
    {
      target: null,
      title: '歡迎來到 CREAFLY！',
      body: '你有一台自己的無人機了！花 30 秒認識畫面，馬上起飛。',
    },
    {
      target: 'task-hud',
      title: '這一關要做什麼',
      body: '左上角是任務。照著步驟做，做完就過關。',
    },
    {
      target: isTouchDevice ? ['joystick-left', 'help-hud'] : 'help-hud',
      title: '怎麼操控？',
      body: controlBody,
    },
    {
      target: 'status-hud',
      title: '飛行儀表',
      body: '下方顯示高度、速度和機頭方向。點右邊的箭頭，可以看這趟飛了多久、多遠。',
    },
    {
      target: 'mode-mp-toggle',
      title: '兩種玩法',
      body: '「手動」直接開飛；「程式」用積木寫程式命令無人機飛。',
    },
    {
      target: ['level-selector', 'portrait-menu-btn'],
      title: '選關卡',
      body: '上方中間是目前的關卡，點它就能換關（手機在右上角選單裡）。跟著老師的進度玩！',
    },
    {
      target: ['header-more-btn', 'portrait-menu-btn'],
      title: '設定都在這裡',
      body: '視角、真實物理、搖桿連線、背景和聲音都收在設定裡。暫停在它左邊（鍵盤 P）。',
    },
  ];
}

function resolveTarget(target: Step['target']): HTMLElement | null {
  if (target === null) return null;
  const ids = Array.isArray(target) ? target : [target];
  const els = ids.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => !!el);
  return els.find((el) => el.offsetParent !== null) ?? els[0] ?? null;
}

export function initOnboarding(): void {
  const force = new URLSearchParams(location.search).get('guide') === '1';
  let playerReady = false;
  let introSeen = false;
  let started = false;

  const maybeStart = (): void => {
    if (started || !playerReady || !introSeen) return;
    if (!force && localStorage.getItem(LS_DONE)) return;
    started = true;
    // 等 intro modal 完整浮出再開始（避免和登入 toast 疊在一起）
    setTimeout(() => startTour(), 600);
  };

  bus.on('player-ready', () => {
    playerReady = true;
    maybeStart();
  });
  bus.on('level-intro', () => {
    introSeen = true;
    maybeStart();
  });

  // 重看入口：頭像下拉的「新手引導」
  document.getElementById('player-guide')?.addEventListener('click', () => {
    document.getElementById('player-hud')?.classList.remove('open');
    startTour();
  });
}

function startTour(): void {
  if (document.getElementById('guide-root')) return;
  const steps = buildSteps().filter((s) => s.target === null || resolveTarget(s.target));
  if (steps.length === 0) return;
  document.body.classList.add(GUIDE_ACTIVE);

  const root = document.createElement('div');
  root.id = 'guide-root';
  root.innerHTML = `
    <div class="guide-spot"></div>
    <div class="guide-card">
      <div class="guide-progress"></div>
      <div class="guide-title"></div>
      <div class="guide-body"></div>
      <div class="guide-actions">
        <button class="guide-skip" type="button">跳過</button>
        <button class="guide-next" type="button">下一步</button>
      </div>
    </div>`;
  document.body.appendChild(root);

  const spot = root.querySelector<HTMLElement>('.guide-spot')!;
  const card = root.querySelector<HTMLElement>('.guide-card')!;
  const progressEl = root.querySelector<HTMLElement>('.guide-progress')!;
  const titleEl = root.querySelector<HTMLElement>('.guide-title')!;
  const bodyEl = root.querySelector<HTMLElement>('.guide-body')!;
  const nextBtn = root.querySelector<HTMLButtonElement>('.guide-next')!;
  const skipBtn = root.querySelector<HTMLButtonElement>('.guide-skip')!;

  let idx = 0;

  const render = (): void => {
    const step = steps[idx]!;
    progressEl.textContent = `${idx + 1} / ${steps.length}`;
    titleEl.textContent = step.title;
    bodyEl.textContent = step.body;
    nextBtn.textContent = idx === steps.length - 1 ? '開始飛行' : '下一步';
    skipBtn.hidden = idx === steps.length - 1;

    const el = resolveTarget(step.target);
    const visible = !!el && el.offsetParent !== null;
    if (el && visible) {
      const r = el.getBoundingClientRect();
      const pad = 6;
      spot.style.display = 'block';
      spot.style.left = `${r.left - pad}px`;
      spot.style.top = `${r.top - pad}px`;
      spot.style.width = `${r.width + pad * 2}px`;
      spot.style.height = `${r.height + pad * 2}px`;
      // 卡片放目標下方；放不下就放上方；水平 clamp 進視窗
      const cw = Math.min(340, window.innerWidth - 24);
      card.style.maxWidth = `${cw}px`;
      const below = r.bottom + 12;
      const cardH = card.offsetHeight || 160;
      const cardW = card.offsetWidth || cw;
      const top = below + cardH > window.innerHeight - 12 ? r.top - cardH - 12 : below;
      const left = Math.max(12, Math.min(r.left, window.innerWidth - cw - 12));
      const parked = avoidStartButton(
        { left, top: Math.max(12, top), width: cardW, height: cardH },
      );
      card.style.transform = 'none';
      card.style.top = `${parked.top}px`;
      card.style.left = `${parked.left}px`;
    } else {
      // 置中卡片改放上緣。遮罩不吃點擊，卡片再避開關卡說明的「開始」。
      spot.style.display = 'block';
      spot.style.left = '50vw';
      spot.style.top = '46vh';
      spot.style.width = '0px';
      spot.style.height = '0px';
      card.style.transform = 'none';
      card.style.maxWidth = `${Math.min(360, window.innerWidth - 24)}px`;
      const cardW = Math.min(360, window.innerWidth - 24);
      const cardH = card.offsetHeight || 180;
      const parked = GuidePlacement.centered(
        { width: window.innerWidth, height: window.innerHeight },
        { width: cardW, height: cardH },
        startButtonRect(),
      );
      card.style.top = `${parked.top}px`;
      card.style.left = `${parked.left}px`;
    }
  };

  const startButtonRect = (): GuideRect | null => {
    const intro = document.getElementById('level-intro');
    const start = document.getElementById('level-intro-start');
    if (!intro?.classList.contains('show') || !start) return null;
    const r = start.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return null;
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  };

  const avoidStartButton = (cardRect: GuideRect): { left: number; top: number } => {
    const start = startButtonRect();
    if (!start || !GuidePlacement.overlaps(cardRect, start)) {
      return { left: cardRect.left, top: cardRect.top };
    }
    return GuidePlacement.avoid(
      { width: window.innerWidth, height: window.innerHeight },
      cardRect,
      start,
    );
  };

  const finish = (): void => {
    try {
      localStorage.setItem(LS_DONE, '1');
    } catch {
      /* 私密視窗：下次還會再看一次 */
    }
    document.body.classList.remove(GUIDE_ACTIVE);
    root.remove();
    window.removeEventListener('resize', render);
  };

  nextBtn.addEventListener('click', () => {
    if (idx >= steps.length - 1) {
      finish();
      return;
    }
    idx++;
    render();
  });
  skipBtn.addEventListener('click', finish);
  window.addEventListener('resize', render);
  render();
}
