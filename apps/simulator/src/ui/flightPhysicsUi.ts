// 簡易 ↔ 真實物理：設定面板的切換鈕與細項開關、儀表卡裡的「推力 vs 重量」。
// 選擇記在 localStorage（每台平板自己的偏好）。真實物理在所有模式生效（關卡、程式、足球、大亂鬥）。
// 第 4 章這類「一定要真實物理」的關卡：切換鈕鎖住，離開那關回到自己的選擇。
import { droneState, flags, forwardVec, realFlight, rightVec } from '../core/droneState';
import { bus, toast } from '../core/events';
import { realPhysicsOn, setFlightPhysics, setRealOptions } from '../core/physics';
import { RealFlight } from '../core/realFlight';
import { RealOptions } from '../core/realOptions';
import { GameSession } from '../core/session';
import { iconHtml } from './icons';
import { PhysicsReadout } from './physicsReadout';
import { normalizeRealOptions, type FlightPhysics, type RealFlightOptions, type WindChoice } from '@creafly/shared';

const LS_PHYSICS = 'creafly_flight_physics';
const LS_REAL_OPTS = 'creafly_real_opts';

function readSavedOpts(): RealFlightOptions {
  try {
    const raw = localStorage.getItem(LS_REAL_OPTS);
    return normalizeRealOptions(raw ? JSON.parse(raw) : null);
  } catch {
    return normalizeRealOptions(null);
  }
}

function saveOpts(o: RealFlightOptions): void {
  try {
    localStorage.setItem(LS_REAL_OPTS, JSON.stringify(o));
  } catch {
    /* 私密視窗：只在這次有效 */
  }
}

const WIND_ORDER: WindChoice[] = ['level', 'off', 'light', 'strong'];
const WIND_LABEL: Record<WindChoice, string> = { level: '依關卡', off: '關', light: '微風', strong: '強風' };
const TOGGLES = ['altHold', 'groundEffect', 'propWash', 'crash'] as const;

/** 風從哪邊吹來（相對機頭）：8 個方位 */
export function windFromLabel(windX: number, windZ: number, yaw: number): string {
  const f = forwardVec(yaw);
  const r = rightVec(yaw);
  // 「從哪來」= 風速的反方向
  const along = -(windX * f.x + windZ * f.z);
  const side = -(windX * r.x + windZ * r.z);
  const deg = (Math.atan2(side, along) * 180) / Math.PI; // 0 = 從正前方，+ = 從右
  const names = ['前方', '右前', '右邊', '右後', '後方', '左後', '左邊', '左前'];
  const idx = ((Math.round(deg / 45) % 8) + 8) % 8;
  return names[idx]!;
}

function readSaved(): FlightPhysics {
  try {
    return localStorage.getItem(LS_PHYSICS) === 'real' ? 'real' : 'arcade';
  } catch {
    return 'arcade';
  }
}

function save(mode: FlightPhysics): void {
  try {
    localStorage.setItem(LS_PHYSICS, mode);
  } catch {
    /* 私密視窗：只在這次有效 */
  }
}

const $ = (id: string): HTMLElement | null => document.getElementById(id);

/** 狀態卡底部的儀表（第一次需要時才建，簡易物理的人看不到） */
function buildGauge(): HTMLElement | null {
  // 儀表卡裡專門留給油門的一格（在數字列上方）；舊版面沒有這格就掛在卡片尾端
  const card = $('status-physics') ?? $('status-hud');
  if (!card) return null;
  const el = document.createElement('div');
  el.id = 'physics-live';
  el.className = 'physics-live';
  el.hidden = true;
  el.setAttribute('aria-label', '真實物理');
  el.innerHTML = `
    <div class="physics-head" title="上升／下降是加減油門，放開會保持；50% 剛好懸停">
      <span class="label" id="phys-throttle-label">油門</span><span class="value mono" id="phys-throttle">0%</span>
    </div>
    <div class="physics-bar" aria-hidden="true">
      <div class="physics-fill" id="phys-fill"></div>
      <div class="physics-hover" id="phys-hover"><span>懸停</span></div>
    </div>
    <div class="physics-grid">
      <div class="row" title="推力是重量的幾倍"><span class="label">推力</span><span class="value mono" id="phys-thrust">0.00 × 重量</span></div>
      <div class="row" title="機身傾斜，推力才有往前的分量"><span class="label">傾角</span><span class="value mono" id="phys-tilt">0°</span></div>
      <div class="row wide" title="推力往上的分量減掉重力"><span class="label">上下合力</span><span class="value mono" id="phys-net">力平衡</span></div>
      <div class="row wide physics-wind" id="phys-wind-row" hidden title="風從哪邊吹來（相對機頭）。有風時要往風的方向傾斜才飛得直"><span class="label">風</span><span class="value" id="phys-wind">—</span></div>
      <div class="row wide physics-wash" id="phys-wash-row" hidden title="往下掉太快，飛機掉進自己吹下去的亂流：推力變小、機身會抖。往旁邊飛就甩開了"><span class="label">槳流</span><span class="value" id="phys-wash">掉進自己的下洗氣流</span></div>
    </div>`;
  card.appendChild(el);
  return el;
}

let gauge: HTMLElement | null = null;
const cache = { throttle: '', thrust: '', net: '', balance: '', tilt: '', fill: -1, auto: false, wash: false, wind: '' };

/** 每畫面：開了真實物理就更新儀表（手動、程式、自動回家都看得到推力與重量） */
export function updatePhysicsHud(): void {
  const show = realPhysicsOn();
  if (!show) {
    if (gauge && !gauge.hidden) gauge.hidden = true;
    if (cache.auto) {
      cache.auto = false;
      document.body.classList.remove('throttle-auto');
    }
    return;
  }
  gauge ??= buildGauge();
  if (!gauge) return;
  if (gauge.hidden) gauge.hidden = false;
  const v = PhysicsReadout.of({
    throttle: realFlight.throttle,
    thrustRatio: realFlight.thrust * RealFlight.THRUST_TO_WEIGHT,
    netLift: RealFlight.netLift(),
    tilt: RealFlight.tilt(),
    hover: RealFlight.HOVER,
    grounded: droneState.isGrounded,
  });
  const set = (id: string, key: 'throttle' | 'thrust' | 'net' | 'tilt'): void => {
    if (cache[key] === v[key]) return;
    cache[key] = v[key];
    const el = $(id);
    if (el) el.textContent = v[key];
  };
  set('phys-throttle', 'throttle');
  set('phys-thrust', 'thrust');
  set('phys-net', 'net');
  set('phys-tilt', 'tilt');
  if (cache.fill !== v.fillPct) {
    cache.fill = v.fillPct;
    const fill = $('phys-fill');
    if (fill) fill.style.width = `${v.fillPct}%`;
    const hover = $('phys-hover');
    if (hover) hover.style.left = `${v.hoverPct}%`;
  }
  if (cache.balance !== v.balance) {
    cache.balance = v.balance;
    gauge.dataset.balance = v.balance;
  }
  // 油門是誰在控：飛控（定高、程式、回家）或飛手自己
  const auto = RealFlight.autoThrottle || droneState.returning || flags.mode === 'program';
  if (cache.auto !== auto) {
    cache.auto = auto;
    const label = $('phys-throttle-label');
    if (label) label.textContent = auto ? '油門（飛控）' : '油門';
    // 操作說明：飛控定高時升降桿還是「升降」，不是加減油門
    document.body.classList.toggle('throttle-auto', auto);
  }
  const w = RealFlight.lastWind;
  const ws = Math.hypot(w.x, w.z);
  const windText = ws < 0.15 ? '' : `${ws.toFixed(1)} m/s・從${windFromLabel(w.x, w.z, droneState.yaw)}吹來`;
  if (cache.wind !== windText) {
    cache.wind = windText;
    const row = $('phys-wind-row');
    const val = $('phys-wind');
    if (row) row.hidden = windText === '';
    if (val) val.textContent = windText;
  }
  const wash = RealFlight.lastWash > 0.25;
  if (cache.wash !== wash) {
    cache.wash = wash;
    const row = $('phys-wash-row');
    if (row) row.hidden = !wash;
  }
}

/** 切到真實物理的提示：依目前在做什麼講油門怎麼控 */
function realToast(): string {
  if (flags.mode === 'program') return '真實物理：積木下指令，飛控照著飛，會慢一點、停下來會晃一下';
  if (GameSession.active === 'soccer-practice' || GameSession.active === 'soccer-match') {
    return '真實物理：有重力與慣性。新手／模擬／專業由飛控定高，「無定高」要自己控油門';
  }
  return '真實物理：有重力與慣性，油門要自己控制。上升／下降是加減油門，放開會保持';
}

/** 細項開關：顯示目前值、關卡強制的鎖住 */
function syncOptions(): void {
  const user = RealOptions.user();
  const eff = RealOptions.effective();
  const locked = new Set(RealOptions.forcedKeys());
  // 這個場次用不到的細項（足球沒有定高輔助、風、墜毀；大亂鬥不墜毀）：停用、標「不適用」
  const kind = RealOptions.activityKind();
  const na = new Set<string>(kind === 'soccer' ? ['altHold', 'wind', 'crash'] : kind === 'arena' ? ['crash'] : []);
  for (const key of TOGGLES) {
    const b = $(`real-opt-${key}`) as HTMLButtonElement | null;
    if (!b) continue;
    const on = locked.has(key) || na.has(key) ? eff[key] : user[key];
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.classList.toggle('active', on);
    b.classList.toggle('is-na', na.has(key));
    b.disabled = locked.has(key) || na.has(key);
    b.dataset['lockTitle'] = locked.has(key) ? (RealOptions.activityKind() ? '老師固定這樣設定' : '這一關固定這樣設定') : '';
  }
  const wb = $('real-opt-wind') as HTMLButtonElement | null;
  if (wb) {
    const choice = locked.has('wind') ? eff.wind : user.wind;
    let label = WIND_LABEL[choice];
    if (choice === 'level') label += RealOptions.levelHasWind() ? '（有風）' : '（沒風）';
    const span = wb.querySelector('span');
    if (span) span.textContent = `風：${label}`;
    wb.classList.toggle('is-na', na.has('wind'));
    wb.disabled = locked.has('wind') || na.has('wind');
  }
}

/** 物理切換鈕：這關一定要真實物理、或老師鎖了活動的物理時鎖住 */
function syncPhysicsLock(btn: HTMLElement | null): void {
  if (!(btn instanceof HTMLButtonElement)) return;
  const forced = RealOptions.forcedPhysics();
  btn.disabled = forced !== null;
  btn.title = !forced
    ? '切換飛行物理：簡易（放開就停）／真實（四軸剛體：重力、慣性、馬達延遲、槳流）。所有模式都生效'
    : RealOptions.activityKind()
      ? `老師已把這個活動固定成${forced === 'real' ? '真實' : '簡易'}物理，離開活動會回到你的選擇`
      : '這一關固定用真實物理（教力與運動），離開這關會回到你的選擇';
}

export function initFlightPhysicsUi(): void {
  const btn = $('physics-btn');
  const sync = (): void => {
    const real = flags.physics === 'real';
    document.body.classList.toggle('physics-real', real);
    if (!btn) return;
    btn.innerHTML = `${iconHtml('atom')}<span>物理：${real ? '真實' : '簡易'}</span>`;
    btn.classList.toggle('active', real);
    btn.setAttribute('aria-pressed', real ? 'true' : 'false');
    syncPhysicsLock(btn);
  };
  bus.on('physics-changed', sync);
  setRealOptions(readSavedOpts());
  setFlightPhysics(readSaved());
  sync();
  syncOptions();
  bus.on('real-options-changed', syncOptions);
  bus.on('soccer-exited', syncOptions);
  bus.on('arena-exited', syncOptions);

  // 換關、進出活動、老師改設定：被鎖就照鎖的，不然回到自己的選擇（目標本身就合鎖，不會被擋）
  const applySessionPhysics = (): void => {
    const target = RealOptions.forcedPhysics() ?? readSaved();
    if (flags.physics !== target) setFlightPhysics(target);
    sync();
    syncOptions();
  };
  for (const ev of ['level-loaded', 'level-cleared', 'soccer-entered', 'arena-entered', 'soccer-exited', 'arena-exited'] as const) {
    bus.on(ev, applySessionPhysics);
  }
  bus.on('activity-physics-changed', applySessionPhysics);

  btn?.addEventListener('click', () => {
    const next: FlightPhysics = flags.physics === 'real' ? 'arcade' : 'real';
    setFlightPhysics(next);
    if (flags.physics !== next) return; // 被關卡擋下
    save(next);
    toast(
      next === 'real'
        ? realToast()
        : '簡易物理：放開搖桿就停在空中',
      next === 'real' ? 'warning' : 'success',
    );
  });

  for (const key of TOGGLES) {
    $(`real-opt-${key}`)?.addEventListener('click', () => {
      const next = { ...RealOptions.user(), [key]: !RealOptions.user()[key] };
      setRealOptions(next);
      saveOpts(RealOptions.user());
    });
  }
  $('real-opt-wind')?.addEventListener('click', () => {
    const cur = RealOptions.user().wind;
    const wind = WIND_ORDER[(WIND_ORDER.indexOf(cur) + 1) % WIND_ORDER.length]!;
    setRealOptions({ ...RealOptions.user(), wind });
    saveOpts(RealOptions.user());
    if (wind !== 'off' && wind !== 'level' && (GameSession.active === 'soccer-practice' || GameSession.active === 'soccer-match')) {
      toast('足球在室內，沒有風；回到關卡或大亂鬥才會吹', 'warning');
    }
  });
}
