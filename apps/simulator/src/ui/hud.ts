// HUD：狀態列（高度/速度/機頭/狀態/模式）、本趟飛行回顧、任務進度、
// passZone 進度條、氣球計數、returnHome 步驟、機頭方向引導、toast、關卡計時。
// 60fps 更新的數字用直接 textContent 寫入（updateFrame 由主迴圈每幀呼叫）。
// 回顧數字來自固定 tick 累加器，這裡只負責顯示。
import { headingLabel, normalizeDeg, RAD2DEG } from '@creafly/shared';
import { bus } from '../core/events';
import { droneState, lenVec3, TICK_HZ } from '../core/droneState';
import { FlightReview, type FlightReviewStats } from '../core/flightReview';
import { levelState, levelElapsedMs, getFaceGuidance } from '../core/level';
import { inkSetColor } from '../core/pen';
import { matchClockOwned } from './soccerHud';
import { PortraitChrome } from './portraitChrome';

const $ = (id: string): HTMLElement | null => document.getElementById(id);

/** 操作說明卡收合狀態（§5.2：預設展開，收合記 localStorage） */
const LS_HELP_COLLAPSED = 'creafly_help_collapsed';

let toastTimeout: number | null = null;
/** 過關結算卡會顯示同一組數字時，不再疊一張降落卡 */
let blockPostFlight = false;
let wasFlying = false;

const REVIEW_OFF = 'flight-review-off';

function paintReviewGrid(
  cardId: string | null,
  gridId: string,
  stats: FlightReviewStats,
  sig: string,
): void {
  if (cardId) {
    const card = $(cardId);
    if (!card || card.hidden) return;
  }
  const grid = $(gridId);
  if (!grid || grid.dataset['sig'] === sig) return;
  fillFlightReviewGrid(grid, stats);
  grid.dataset['sig'] = sig;
}

export function fillFlightReviewGrid(root: HTMLElement, stats: FlightReviewStats): void {
  root.replaceChildren();
  for (const line of FlightReview.lines(stats)) {
    const cell = document.createElement('div');
    cell.className = 'flight-review-cell';
    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = line.label;
    const value = document.createElement('span');
    value.className = 'value mono';
    value.textContent = line.value;
    cell.append(label, value);
    root.append(cell);
  }
}

function portraitPhone(): boolean {
  return !!window.matchMedia?.(PortraitChrome.QUERY).matches;
}

/** 直式與矮橫式沒有第二張卡的空位，結算改標在本趟數字上（不增加高度）。 */
function compactReview(): boolean {
  if (portraitPhone()) return true;
  return !!window.matchMedia?.('(orientation: landscape) and (max-height: 520px)').matches;
}

/** 直式／矮橫式降落後：儀表展開區轉綠，標示「這趟結束了」（不另開一張卡） */
function markLiveSettled(on: boolean): void {
  $('status-hud')?.classList.toggle('settled', on);
}

function hideFlightReviewCard(): void {
  const card = $('flight-review');
  if (card) card.hidden = true;
  markLiveSettled(false);
}

function showFlightReviewCard(stats: FlightReviewStats): void {
  if (blockPostFlight || document.body.classList.contains(REVIEW_OFF)) return;
  if (stats.airTicks <= 0) return;
  if (compactReview()) {
    markLiveSettled(true);
    return;
  }
  const card = $('flight-review');
  const grid = $('flight-review-grid');
  if (!card || !grid) return;
  fillFlightReviewGrid(grid, stats);
  card.hidden = false;
}

export function showToast(msg: string, kind = ''): void {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = `show ${kind}`;
  if (toastTimeout) clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => {
    el.className = '';
  }, 2500);
}

function readLs(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLs(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 私密視窗：這次有效就好 */
  }
}

/**
 * 操作說明卡：卡頭點擊收合（收成一行「操作說明」+ chevron），狀態記 localStorage。
 * 學生還沒自己動過開關時，第一次成功起飛又降落後自動收起（會飛了就不用一直佔畫面）。
 */
function initHelpCollapse(): void {
  const hud = $('help-hud');
  const toggle = $('help-hud-toggle');
  if (!hud || !toggle) return;
  const apply = (collapsed: boolean): void => {
    hud.classList.toggle('collapsed', collapsed);
    toggle.setAttribute('aria-expanded', String(!collapsed));
  };
  apply(readLs(LS_HELP_COLLAPSED) === '1');
  toggle.addEventListener('click', () => {
    const collapsed = !hud.classList.contains('collapsed');
    writeLs(LS_HELP_COLLAPSED, collapsed ? '1' : '0');
    apply(collapsed);
  });
  autoCollapseHelp = (): void => {
    if (readLs(LS_HELP_COLLAPSED) !== null) return;
    writeLs(LS_HELP_COLLAPSED, '1');
    apply(true);
  };
}

let autoCollapseHelp: () => void = () => undefined;

export function initHud(): void {
  initHelpCollapse();
  $('flight-review-close')?.addEventListener('click', () => hideFlightReviewCard());
  bus.on('toast', ({ text, kind }) => showToast(text, kind));
  bus.on('state-hud', ({ text }) => {
    const el = $('hud-state');
    if (el) el.textContent = text;
  });

  bus.on('mode-changed', ({ mode }) => {
    const el = $('hud-mode');
    if (el) el.textContent = mode === 'manual' ? '手動' : '程式';
  });

  bus.on('level-loaded', ({ level }) => {
    const taskLevel = $('task-level');
    if (taskLevel) taskLevel.textContent = `${level.id} ${level.name}`;
    // 矮橫式只放得下一行：有步驟就只顯示目前這一步（見 style.css）
    const task = $('task-hud');
    task?.classList.toggle('has-steps', !!level.passZones?.length);
    task?.classList.toggle('has-rings', !!level.rings?.length);
    document.body.classList.remove(REVIEW_OFF);
    blockPostFlight = false;
    wasFlying = false;
    hideFlightReviewCard();
    // 任務圈 HUD
    const missionHud = $('mission-hud');
    if (missionHud) missionHud.style.display = level.rings?.length ? 'block' : 'none';
    buildRingDots(level.rings?.length ?? 0);
    updateRingCount(0, level.rings?.length ?? 0);
    // passZone 進度條
    const bar = $('progress-bar');
    if (bar) bar.style.display = level.passZones?.length ? 'block' : 'none';
    if (level.passZones?.length) initProgressBar(level.passZones.map((z) => z.label));
    // 氣球 HUD
    const balloonHud = $('balloon-hud');
    if (balloonHud) balloonHud.style.display = level.balloons?.length ? 'block' : 'none';
    const bc = $('balloon-count');
    if (bc) bc.textContent = `0/${level.balloons?.length ?? 0}`;
    // returnHome 步驟
    const rh = $('returnhome-step');
    if (rh) {
      if (level.returnHome) setReturnHomeStep('pending');
      else rh.style.display = 'none';
    }
    // 計時顯示（freeplay 不計時）
    const lt = $('level-timer');
    // 足球對戰進行中時，這格是比分列，不讓關卡計時蓋掉
    if (lt && !matchClockOwned()) lt.textContent = level.freeplay ? '自由活動' : '0.0s';
    // 畫畫教室：俯視 + 程式驅動，鍵盤操作說明 HUD 反而擋住畫面 → 該關隱藏
    const help = $('help-hud');
    if (help) help.style.display = level.draw ? 'none' : '';
    // 筆色選擇列：關卡 JSON 有 penColors 才顯示（手動飛行也能換色畫）
    buildPenBar(level.penColors);
  });

  // 筆色改變（積木換色 / 隨機換色 / 點選色塊）→ 同步高亮目前筆色
  bus.on('pen-color-changed', ({ color }) => {
    document.querySelectorAll<HTMLButtonElement>('.pen-swatch').forEach((b) => {
      b.classList.toggle('active', b.dataset['color'] === color);
    });
  });

  // 關卡清除（進大亂鬥）：關卡相關 HUD 全部收起
  bus.on('level-cleared', () => {
    const taskLevel = $('task-level');
    if (taskLevel) taskLevel.textContent = '';
    $('task-hud')?.classList.remove('has-steps', 'has-rings');
    document.body.classList.add(REVIEW_OFF);
    hideFlightReviewCard();
    ['mission-hud', 'progress-bar', 'balloon-hud', 'returnhome-step', 'heading-hud', 'pen-bar'].forEach(
      (id) => {
        const e = $(id);
        if (e) e.style.display = 'none';
      },
    );
  });

  bus.on('ring-passed', ({ collected, total }) => updateRingCount(collected, total));
  bus.on('rings-reset', () => {
    blockPostFlight = false;
    wasFlying = droneState.isFlying;
    hideFlightReviewCard();
    updateRingCount(0, levelState.rings.length);
    if (levelState.current?.returnHome) setReturnHomeStep('pending');
  });
  bus.on('zone-passed', () => updateZoneProgress());
  // 要停留的任務點：步驟後面寫「停住 1.2／3 秒」
  bus.on('zone-hold', ({ index, held, need, slowEnough }) => {
    const step = $('progress-steps')?.children[index] as HTMLElement | undefined;
    if (!step) return;
    const base = step.dataset['label'] ?? step.textContent ?? '';
    step.dataset['label'] = base;
    let note = '';
    if (held > 0 && held < need) note = `（停住 ${held.toFixed(1)}／${need} 秒）`;
    else if (held === 0 && !slowEnough) note = '（太快了，要停住）';
    step.textContent = base + note;
  });
  bus.on('balloon-popped', ({ collected, total }) => {
    const bc = $('balloon-count');
    if (bc) bc.textContent = `${collected}/${total}`;
  });
  bus.on('return-home', ({ phase }) => setReturnHomeStep(phase));

  bus.on('program-running', ({ running }) => {
    document.body.classList.toggle('program-running', running);
    const run = $('btn-run') as HTMLButtonElement | null;
    const stop = $('btn-stop') as HTMLButtonElement | null;
    if (run) run.disabled = running;
    if (stop) stop.disabled = !running;
    if (!running) showFlightReviewCard(FlightReview.snapshot());
  });

  // 過關卡自己會秀回顧；這裡把降落小卡收掉，避免兩張疊在一起
  bus.on('level-complete', () => {
    blockPostFlight = true;
    hideFlightReviewCard();
  });
}

/** 筆色選擇列（畫畫教室）：由關卡 JSON 的 penColors 驅動，點色塊直接換筆色 */
function buildPenBar(penColors: string[] | undefined): void {
  const bar = $('pen-bar');
  const holder = $('pen-swatches');
  if (!bar || !holder) return;
  holder.innerHTML = '';
  if (!penColors?.length) {
    bar.style.display = 'none';
    return;
  }
  penColors.forEach((color) => {
    const btn = document.createElement('button');
    btn.className = 'pen-swatch';
    btn.dataset['color'] = color.toLowerCase();
    btn.style.background = color;
    btn.title = `換筆色 ${color}`;
    btn.addEventListener('click', () => inkSetColor(color));
    holder.appendChild(btn);
  });
  bar.style.display = 'block';
}

function buildRingDots(total: number): void {
  const holder = $('ring-dots');
  if (!holder) return;
  holder.innerHTML = '';
  for (let i = 0; i < total; i++) {
    const dot = document.createElement('div');
    dot.className = 'ring-dot' + (i === 0 ? ' current' : '');
    dot.id = `dot-${i}`;
    holder.appendChild(dot);
  }
  const totalEl = $('rings-total');
  if (totalEl) totalEl.textContent = String(total);
}

function updateRingCount(collected: number, total: number): void {
  const el = $('rings-passed');
  if (el) el.textContent = String(collected);
  for (let i = 0; i < total; i++) {
    const dot = $(`dot-${i}`);
    if (!dot) continue;
    dot.className = 'ring-dot';
    if (i < collected) dot.classList.add('done');
    else if (i === collected) dot.classList.add('current');
  }
}

function initProgressBar(labels: string[]): void {
  const steps = $('progress-steps');
  const text = $('progress-text');
  if (steps) {
    steps.innerHTML = '';
    labels.forEach((label, i) => {
      const step = document.createElement('div');
      step.className = 'step' + (i === 0 ? ' active' : '');
      step.textContent = `${i + 1}. ${label || `步驟 ${i + 1}`}`;
      step.dataset['label'] = step.textContent;
      steps.appendChild(step);
    });
  }
  if (text) text.textContent = `0/${labels.length}`;
}

function updateZoneProgress(): void {
  const s = levelState;
  const total = s.zoneProgress.length;
  const done = s.zoneProgress.filter(Boolean).length;
  const text = $('progress-text');
  if (text) text.textContent = `${done}/${total}`;
  const activeIdx = s.zoneProgress.findIndex((p) => !p);
  const steps = $('progress-steps');
  steps?.querySelectorAll('.step').forEach((step, i) => {
    step.classList.toggle('completed', !!s.zoneProgress[i]);
    const label = (step as HTMLElement).dataset['label'];
    if (s.zoneProgress[i] && label) step.textContent = label;
    step.classList.toggle('active', i === activeIdx);
  });
}

function setReturnHomeStep(phase: 'pending' | 'return' | 'land' | 'done'): void {
  const el = $('returnhome-step');
  if (!el) return;
  const map = {
    pending: { t: '最後：飛回起飛墊並降落', cls: '' },
    return: { t: '飛回起飛墊（原點）', cls: 'active' },
    land: { t: '降落在起飛墊上', cls: 'active' },
    done: { t: '✓ 已降落，完成！', cls: 'done' },
  } as const;
  const m = map[phase];
  el.textContent = m.t;
  el.className = `rh-step ${m.cls}`;
  el.style.display = 'block';
}

// ---- 每幀更新（直接 textContent，避免任何框架開銷）----
const cache = { alt: '', spd: '', head: '', timer: '', air: '', dist: '', top: '', ceil: '' };

// 足球：機頭方向以飛手站的那一端為準（往場內＝前）。藍隊站 -z 端，世界方向要轉 180°，
// 不然機頭朝對方球門卻顯示「後」。離開足球（sign = null）回到世界方向。
let pilotYawOffsetDeg = 0;
bus.on('soccer-view-changed', ({ sign }) => {
  pilotYawOffsetDeg = sign !== null && sign < 0 ? 180 : 0;
});

export function updateHudFrame(): void {
  const altEl = $('hud-alt');
  const spdEl = $('hud-spd');
  const headEl = $('hud-heading');
  const timerEl = $('level-timer');

  const alt = droneState.position.y.toFixed(1);
  if (altEl && alt !== cache.alt) {
    altEl.textContent = alt;
    cache.alt = alt;
  }
  // 關卡：位置差（程式模式速度向量是 0）。足球：回顧不累計，改看速度向量。
  const spd = FlightReview.displaySpeedMps(lenVec3(droneState.velocity) * TICK_HZ).toFixed(1);
  if (spdEl && spd !== cache.spd) {
    spdEl.textContent = spd;
    cache.spd = spd;
  }
  const head = headingLabel(normalizeDeg(droneState.yaw * RAD2DEG - pilotYawOffsetDeg));
  if (headEl && head !== cache.head) {
    headEl.textContent = head;
    cache.head = head;
  }
  if (timerEl && !matchClockOwned() && levelState.current && !levelState.current.freeplay) {
    const t = `${(levelElapsedMs() / 1000).toFixed(1)}s`;
    if (t !== cache.timer) {
      timerEl.textContent = t;
      cache.timer = t;
    }
  }

  const stats = FlightReview.snapshot();
  const review = FlightReview.lines(stats);
  const line = (label: string): string => review.find((item) => item.label === label)?.value ?? '';
  const tight = (value: string): string => value.replaceAll(' ', '');
  const air = tight(line('空中時間'));
  const dist = tight(line('飛行距離'));
  // 即時列空間小，極速只留數字；單位在完整回顧卡上。兩邊都讀同一組 lines()。
  const top = line('最高速度').replace(' m/s', '').trim();
  const ceil = tight(line('最高高度'));
  const airEl = $('hud-air');
  const distEl = $('hud-dist');
  const topEl = $('hud-top');
  const ceilEl = $('hud-ceil');
  if (airEl && air !== cache.air) {
    airEl.textContent = air;
    cache.air = air;
  }
  if (distEl && dist !== cache.dist) {
    distEl.textContent = dist;
    cache.dist = dist;
  }
  if (topEl && top !== cache.top) {
    topEl.textContent = top;
    cache.top = top;
  }
  if (ceilEl && ceil !== cache.ceil) {
    ceilEl.textContent = ceil;
    cache.ceil = ceil;
  }
  // 降落小卡與過關結算跟即時列用同一份快照，避免一邊還在累加、另一邊停在舊數字。
  const sig = review.map((item) => item.value).join('|');
  paintReviewGrid('flight-review', 'flight-review-grid', stats, sig);
  if ($('level-complete')?.classList.contains('show')) {
    paintReviewGrid(null, 'level-complete-review', stats, sig);
  }

  const flying = droneState.isFlying;
  if (!wasFlying && flying) {
    blockPostFlight = false;
    markLiveSettled(false);
  }
  if (wasFlying && !flying && !blockPostFlight) showFlightReviewCard(FlightReview.snapshot());
  if (wasFlying && !flying) autoCollapseHelp();
  wasFlying = flying;

  updateHeadingGuide();
}

// 旋轉鑽圈（faceYaw）機頭方向 HUD
let lastGuideHtml = '';

function updateHeadingGuide(): void {
  const hud = $('heading-hud');
  if (!hud) return;
  const g = getFaceGuidance();
  if (!g) {
    if (hud.style.display !== 'none') hud.style.display = 'none';
    lastGuideHtml = '';
    return;
  }
  hud.style.display = 'block';
  const html = g.aligned
    ? `機頭：${headingLabel(g.yawDeg)}　<b class="ok">對準圈 ${g.ringIndex + 1} 了！往前飛穿過</b>`
    : `機頭：${headingLabel(g.yawDeg)}　目標：${headingLabel(g.targetDeg)}　<b class="warn">${g.signed > 0 ? '往左轉 ←' : '往右轉 →'}</b>`;
  if (html !== lastGuideHtml) {
    hud.innerHTML = html;
    lastGuideHtml = html;
  }
}
