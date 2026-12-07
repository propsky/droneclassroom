// 搖桿設定面板 + 連線提示 — 死區/反轉微調、校正精靈入口、各裝置連線引導。
import { bus, toast } from '../core/events';
import {
  gamepadConfig,
  saveGamepadConfig,
  resetGamepadConfig,
  startCalibration,
  calibration,
} from '../input/calibration';
import { gamepadState, supportsGamepadApi } from '../input/gamepad';
import { bleState, isBleSupported } from '../input/ble';
import { isTouchDevice } from '../input/joystick';
import { YawExpoPreference } from '../input/yawExpoPref';
import { DeviceModel } from '../input/deviceModel';
import { RateMeter } from '../input/rateMeter';
import { PadDiagnostics } from '../input/padDiagnostics';

const $ = (id: string): HTMLElement | null => document.getElementById(id);

const HINT_LS = 'creafly_pad_hint_dismissed';

// ---- 更新頻率量測：只在設定面板開著時，另開計時器每 4ms 讀一次 ----
// 不經過 pollGamepad、不寫 gamepadState，與 60Hz 主迴圈和錄製完全無關。
const RATE_SAMPLE_MS = 4;
const RATE_UI_MS = 250;
const rateMeter = new RateMeter();
let rateTimer: number | null = null;
let lastRateUi = 0;

/** 瀏覽器目前回報的實體搖桿；未連線或 ?fakepad=1（index -1）時回傳 null */
function livePad(): Gamepad | null {
  if (!gamepadState.connected || gamepadState.index === null || gamepadState.index < 0) return null;
  if (!('getGamepads' in navigator)) return null;
  const gp = navigator.getGamepads()[gamepadState.index];
  return gp && gp.connected ? gp : null;
}

function syncLiveDiag(gp: Gamepad | null, now: number): void {
  const rateEl = $('pad-settings-rate');
  if (rateEl) {
    const reading = gp ? rateMeter.reading(now) : null;
    rateEl.hidden = !gp;
    rateEl.classList.toggle('slow', reading?.verdict === 'slow');
    if (gp) rateEl.textContent = PadDiagnostics.rateText(reading);
  }
  const noAxes = $('pad-settings-noaxes');
  if (noAxes) noAxes.hidden = !(gp && PadDiagnostics.hasNoAxes(gp.axes.length, true));
}

function sampleRate(): void {
  if (!$('pad-settings-overlay')?.classList.contains('show')) {
    stopRateSampler();
    return;
  }
  const now = performance.now();
  const gp = livePad();
  if (gp) rateMeter.observe(gp.timestamp, now);
  if (now - lastRateUi >= RATE_UI_MS) {
    lastRateUi = now;
    syncLiveDiag(gp, now);
  }
}

function startRateSampler(): void {
  if (rateTimer !== null) return;
  rateMeter.reset();
  lastRateUi = 0;
  rateTimer = window.setInterval(sampleRate, RATE_SAMPLE_MS);
  sampleRate();
}

function stopRateSampler(): void {
  if (rateTimer === null) return;
  window.clearInterval(rateTimer);
  rateTimer = null;
}

async function copyDiagnostics(): Promise<void> {
  const gp = livePad();
  const text = PadDiagnostics.report({
    userAgent: navigator.userAgent,
    id: gp ? gp.id : gamepadState.connected ? gamepadState.id : null,
    mapping: gp?.mapping ?? '',
    axes: gp ? gp.axes.length : gamepadState.axes.length,
    buttons: gp ? gp.buttons.length : gamepadState.buttons.length,
    rate: rateMeter.reading(performance.now()),
    ble: bleState.connected ? bleState.deviceName : null,
    at: new Date().toISOString(),
  });
  const area = $('pad-diag-text') as HTMLTextAreaElement | null;
  if (area) {
    area.value = text;
    area.hidden = false;
  }
  try {
    // 非 https（例如區網 IP）時 navigator.clipboard 不存在，會落到 catch
    await navigator.clipboard.writeText(text);
    toast('已複製診斷資訊', 'success');
  } catch {
    area?.select();
    toast('無法自動複製，請在下方文字框手動複製', 'warning');
  }
}

function syncStatus(): void {
  const el = $('pad-settings-status');
  if (!el) return;
  if (gamepadState.connected) {
    const name = DeviceModel.displayName(gamepadState.id).substring(0, 48);
    const model = DeviceModel.modelOf(gamepadState.id);
    const sub = model ? `<span class="pad-status-sub mono">USB ${escapeHtml(model)}</span>` : '';
    el.innerHTML = `<span class="pad-status-dot on"></span><span>已連線：<b>${escapeHtml(name)}</b>${sub}</span>`;
    return;
  }
  if (bleState.connected) {
    el.innerHTML = `<span class="pad-status-dot on"></span><span>BLE 已連線：<b>${escapeHtml(
      bleState.deviceName || 'pyController',
    )}</b></span>`;
    return;
  }
  el.innerHTML = `<span class="pad-status-dot"></span><span>尚未連線搖桿</span>`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function syncTuningUi(): void {
  const dz = $('pad-dz') as HTMLInputElement | null;
  const dzVal = $('pad-dz-val');
  const invBtn = $('pad-inv-throttle');
  const gamepadOnly = $('pad-settings-gamepad-only');
  const bleNote = $('pad-settings-ble-note');

  if (dz) dz.value = String(gamepadConfig.deadzone);
  if (dzVal) dzVal.textContent = gamepadConfig.deadzone.toFixed(2);

  if (invBtn) {
    invBtn.textContent = `升降反轉：${gamepadConfig.invertThrottle ? '開' : '關'}`;
    invBtn.classList.toggle('on', gamepadConfig.invertThrottle);
  }

  const expo = YawExpoPreference.get();
  const expoSlider = $('pad-yaw-expo') as HTMLInputElement | null;
  const expoVal = $('pad-yaw-expo-val');
  if (expoSlider) expoSlider.value = String(expo);
  if (expoVal) expoVal.textContent = YawExpoPreference.label(expo);

  const gp = gamepadState.connected;
  const ble = bleState.connected;
  if (gamepadOnly) gamepadOnly.style.display = gp ? 'block' : 'none';
  if (bleNote) bleNote.style.display = ble && !gp ? 'block' : 'none';
  const tuning = $('pad-settings-tuning');
  if (tuning) tuning.style.display = gp ? 'block' : 'none';
}

function openSettings(): void {
  syncStatus();
  syncTuningUi();
  $('pad-settings-overlay')?.classList.add('show');
  startRateSampler();
}

function closeSettings(): void {
  $('pad-settings-overlay')?.classList.remove('show');
  stopRateSampler();
  // 上次複製的診斷文字不留到下次（可能已換了裝置）
  const area = $('pad-diag-text') as HTMLTextAreaElement | null;
  if (area) {
    area.hidden = true;
    area.value = '';
  }
}

export function initPadSettings(): void {
  YawExpoPreference.hydrate(YawExpoPreference.browserStore());

  $('pad-settings-close')?.addEventListener('click', closeSettings);
  $('pad-settings-overlay')?.addEventListener('click', (e) => {
    if (e.target === $('pad-settings-overlay')) closeSettings();
  });

  $('pad-dz')?.addEventListener('input', (e) => {
    const v = parseFloat((e.target as HTMLInputElement).value);
    gamepadConfig.deadzone = v;
    saveGamepadConfig();
    const dzVal = $('pad-dz-val');
    if (dzVal) dzVal.textContent = v.toFixed(2);
  });

  $('pad-yaw-expo')?.addEventListener('input', (e) => {
    const v = parseFloat((e.target as HTMLInputElement).value);
    YawExpoPreference.apply(v);
    YawExpoPreference.persist(YawExpoPreference.browserStore());
    const expoVal = $('pad-yaw-expo-val');
    if (expoVal) expoVal.textContent = YawExpoPreference.label(YawExpoPreference.get());
  });

  $('pad-inv-throttle')?.addEventListener('click', () => {
    gamepadConfig.invertThrottle = !gamepadConfig.invertThrottle;
    saveGamepadConfig();
    syncTuningUi();
    toast(
      `升降反轉：${gamepadConfig.invertThrottle ? '開' : '關'} — 推桿向上現在${
        gamepadConfig.invertThrottle ? '下降' : '上升'
      }`,
      'success',
    );
  });

  $('pad-start-calib')?.addEventListener('click', () => {
    closeSettings();
    startCalibration();
  });

  $('pad-reset-all')?.addEventListener('click', () => {
    resetGamepadConfig();
    YawExpoPreference.apply(0);
    YawExpoPreference.persist(YawExpoPreference.browserStore());
    syncTuningUi();
    toast('已重置搖桿設定', 'success');
  });

  $('calib-fab')?.addEventListener('click', () => openSettings());

  $('pad-copy-diag')?.addEventListener('click', () => {
    void copyDiagnostics();
  });

  bus.on('pad-connection', () => {
    // 換了裝置或斷線：舊的頻率不能沿用到新裝置
    rateMeter.reset();
    syncStatus();
    syncTuningUi();
    updatePadHint();
  });
  bus.on('calib-ended', ({ saved }) => {
    if (saved) syncTuningUi();
  });
}

function hintMessage(): string {
  if (isTouchDevice && isBleSupported()) {
    return '接上搖桿後按任意按鍵，瀏覽器就會偵測到；教室 BLE 手把請按上面的「連線搖桿」（iPad 請用 Bluefy 瀏覽器）。';
  }
  if (isTouchDevice) {
    return '接上搖桿後請按任意按鍵，瀏覽器才會偵測到（iPad Safari 常需此步驟）。';
  }
  if (isBleSupported()) {
    return '接上 USB／藍牙搖桿後按任意按鍵就會偵測到；教室 BLE 手把請按上面的「連線搖桿」。';
  }
  return '接上搖桿後請按任意按鍵讓瀏覽器偵測。';
}

function updatePadHint(): void {
  const hint = $('pad-hint');
  const text = $('pad-hint-text');
  if (!hint || !text) return;

  const connected = gamepadState.connected || bleState.connected;
  if (connected || calibration.active) {
    hint.classList.remove('show');
    return;
  }

  const dismissed = sessionStorage.getItem(HINT_LS) === '1';
  const canUsePad = supportsGamepadApi() || isBleSupported();
  if (!canUsePad || dismissed) {
    hint.classList.remove('show');
    return;
  }

  text.textContent = hintMessage();
  hint.classList.add('show');
}

/** 從「連不上？」打開設定面板，並直接展開檢查清單 */
function openTroubleshooting(): void {
  openSettings();
  const help = $('pad-settings-help') as HTMLDetailsElement | null;
  if (help) help.open = true;
}

export function initPadHint(): void {
  $('pad-hint-help')?.addEventListener('click', openTroubleshooting);
  $('pad-hint-dismiss')?.addEventListener('click', () => {
    sessionStorage.setItem(HINT_LS, '1');
    $('pad-hint')?.classList.remove('show');
  });

  bus.on('pad-connection', updatePadHint);
  bus.on('calib-show', ({ show }) => {
    if (show) $('pad-hint')?.classList.remove('show');
    else updatePadHint();
  });

  setTimeout(updatePadHint, 1200);
}

export { openSettings };
