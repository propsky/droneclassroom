// 組裝入口：固定時步 60Hz 模擬（accumulator pattern）+ 渲染插值。
// 渲染幀率無關；單幀最多補 5 tick 防 spiral of death。
import './ui/style.css';
import { Vector3 } from '@babylonjs/core';
import {
  TICK_MS,
  advanceSimTick,
  droneState,
  flags,
  isManualLocked,
  simNowMs,
} from './core/droneState';
import { loadChapters, resetMission, levelState, setLevelLoadGuard, setInitialLevelResolver } from './core/level';
import { loadLevel } from './net/levelLoad';
import {
  CREAFLY_API,
  runProgram,
  stopProgram,
  setMode,
} from './core/program';
import { meetsMinimumPlayRequirements, probeBrowserCapabilities } from '@creafly/shared';
import { bus, toast } from './core/events';
import { initInputs, tickInputDevices, collectControlFrame, touchJoysticksShouldShow } from './input';
import { registerJoystickLayout } from './input/joystick';
import {
  initRecordingSession,
  beginFrame,
  endFrame,
  setInFixedTick,
} from './core/recordingSession';
import { tickFlightPhysics, tickRecordedLevel } from './core/simTick';
import { realPhysicsOn } from './core/physics';
import { RealFlight } from './core/realFlight';
import { GameSession } from './core/session';
import { getStudentToken } from './net/studentAuth';
import { API_BASE } from './net/backend';
import { createSceneWorld, applySceneEnv, applyLevelFloor, applyHomePadLook } from './render/scene';
import { SceneEnvChoice } from './ui/sceneEnvChoice';
import { initSceneEnvControl } from './ui/sceneEnvControl';
import { DroneVisual } from './render/drone';
import { LevelVisuals } from './render/levelMeshes';
import { InkVisual } from './render/ink';
import { GuideVisual } from './render/guide';
import { FlightFenceVisual } from './render/flightFence';
import { ScaleReference } from './render/scaleReference';
import { WindsockVisual } from './render/windsock';
import { initScaleReferenceToggle } from './ui/scaleReferenceToggle';
import { CourseScale } from './render/courseScale';
import { CameraRig } from './render/cameras';
import { initHud, updateHudFrame } from './ui/hud';
import { initOnboarding } from './ui/onboarding';
import { initOverlays, initPlayer, syncViewButton } from './ui/overlays';
import { initRealToolbar } from './ui/realToolbar';
import { TouchJoystickToggle } from './ui/touchJoystickToggle';
import { initHeaderOverflow } from './ui/headerOverflow';
import { PortraitChrome } from './ui/portraitChrome';
import { HudLayout } from './ui/hudLayout';
import { ProgramLayout } from './ui/programLayout';
import { TouchJoystickLayout } from './ui/touchJoystickLayout';
import { initLevelComplete } from './ui/levelComplete';
import { initCalibrationOverlay } from './ui/calibrationOverlay';
import { initPadSettings, initPadHint } from './ui/padSettings';
import { initStickModeHelp } from './ui/stickModeHelp';
import { initPadUi } from './ui/padUi';
import {
  calibration,
  gamepadConfig,
  startCalibration,
  endCalibration,
  skipCalibStep,
} from './input/calibration';
import { initAudio } from './ui/audio';
import { closeV2, isV2Open, onV2Toggle } from './ui/v2Overlay';
import { initMotorSound, silenceMotorSound, tickMotorSound } from './ui/motorSound';
import { initFlightPhysicsUi, updatePhysicsHud } from './ui/flightPhysicsUi';
import { initImpactPopup } from './ui/impactPopup';
import { initEndCountdown } from './ui/endCountdown';
import { initBroadcastBanner } from './ui/broadcastBanner';
import { ClassLevelCommand } from './net/classLevelCommand';
import { StudentDispatch } from './net/studentDispatch';
import { initWs, rejoin } from './net/ws';
import { isPreviewMode } from './preview';
import { canLoadLevel, firstAllowedLevelId, loadEntitlement } from './net/entitlement';
import { initBlockly } from './blockly';
import {
  initArena,
  arenaState,
  tickArena,
  arenaThrustScale,
  holdArenaFlight,
  enterArena,
  exitArena,
} from './multiplayer/arena';
import { ArenaCloneVisuals } from './render/clones';
import { PlaygroundScene } from './render/playground';
import {
  initSoccerPractice,
  practiceState,
  tickSoccerPractice,
  enterSoccerPractice,
  exitSoccerPractice,
} from './soccer/practice';
import {
  initSoccerMatch,
  soccerState,
  tickSoccerMatch,
  enterSoccerMatch,
  exitSoccerMatch,
  soccerControlsLocked,
} from './multiplayer/soccer';
import { SoccerFieldVisuals } from './render/soccerField';
import { initSoccerHud } from './ui/soccerHud';
import { applySoccerFeel, initSoccerFeelFromUrl, soccerRealTuning } from './soccer/flightFeel';
import { initFpsMeter } from './ui/fpsMeter';
import { FrameGovernor } from './render/frameGovernor';
import { initPwa } from './pwa';

// ---- 場景與渲染 ----
const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
const world = createSceneWorld(canvas);
const droneVisual = new DroneVisual(world.scene, world.shadowGenerator);
const levelVisuals = new LevelVisuals(world.scene);
// 畫畫教室：墨水線與參考線（訂閱 event bus，載入 draw 關卡時自動生效）
new InkVisual(world.scene);
new GuideVisual(world.scene);
// 飛行範圍：地面紅框＋半透明圍牆（關卡有 flightBounds 才畫）
new FlightFenceVisual(world.scene);
// 比例尺：1 m 格線、距離標籤、課桌椅與 140 cm 學生剪影（工具列開關，只在一般關卡顯示）
const scaleReference = new ScaleReference(world.scene);
// 大亂鬥：他人分身 / 名牌 / 氣球 / 光環（訂閱 arena-entered / arena-exited 自動建與清）
const arenaClones = new ArenaCloneVisuals(world.scene, droneVisual);
// 大亂鬥 playground 場地：glb 場景 + Havok 網格碰撞（訂閱 arena-field-changed 自動載卸）
new PlaygroundScene(world.scene);
// ⚽ 足球：場地 / 球門（Havok 門框碰撞）/ 球形保護框 / 隊色分身＋前鋒彩帶
// （訂閱 soccer-entered / soccer-exited 自動建與清）
const soccerVisuals = new SoccerFieldVisuals(world.scene, droneVisual, world.shadowGenerator);
// 風向袋：開了真實物理、而且有風才出現（起飛墊右前方）
new WindsockVisual(world.scene);
const cameraRig = new CameraRig(world.scene);
cameraRig.snapBehindDrone();

// 老師全班傳送：活動切場次、一般關卡載入。先綁好再連線，遲到補送才切得到。
ClassLevelCommand.bind({
  // 老師把全班傳到某關／活動：人在 V2 也要關掉 V2 跟上
  exitTransient: () => {
    closeV2();
    GameSession.exitTransient();
  },
  loadChapter: (levelId) => {
    void loadLevel(levelId, { bypassGuard: true });
  },
  enterSoccerPractice: () => {
    closeV2();
    enterSoccerPractice();
  },
  enterSoccerMatch: () => {
    closeV2();
    enterSoccerMatch();
  },
  enterArena: (mode, field) => {
    closeV2();
    enterArena({ mode, field });
  },
  chapterTitle: (levelId) => levelState.levels.find((l) => l.id === levelId)?.name ?? null,
});

// 教師派送：足球一派送就進場；大亂鬥老師按開始才進場。先綁好再連線。
StudentDispatch.bind(
  (activity, opts) => {
    closeV2();
    if (activity === 'soccer') enterSoccerMatch();
    else enterArena({ mode: opts.arenaMode, field: opts.arenaField });
  },
  (activity) => {
    if (activity === 'soccer') exitSoccerMatch();
    else exitArena();
  },
);

// ---- UI / 輸入 / 音效 / 網路 ----
initHud();
initOverlays();
initRealToolbar(); // 積木工具列：模擬器／真機（在 initOverlays 之後，圖標才掛得上）
initHeaderOverflow(); // header 溢出防護（在 initOverlays 之後：圖標已掛載，量測才準）
initLevelComplete(); // 過關結算卡（下一關 / 再玩一次）
initAudio();
initMotorSound();
initFlightPhysicsUi(); // 簡易 ↔ 真實物理（記在這台裝置；所有模式生效）
initImpactPopup(); // 撞牆／落地夠快時跳「撞擊 3.2 m/s」
if (!isPreviewMode()) {
  initWs();
}
initArena(); // 大亂鬥：訊息分派 + 右下進場按鈕（在 initWs 之後掛 bus）
initSoccerFeelFromUrl();
initSoccerPractice(); // ⚽ 足球單人練習（?soccer=1 後門）
initSoccerMatch(); // ⚽ 多人足球對戰（?soccermp=1 後門）
initSoccerHud(
  () => (practiceState.active ? exitSoccerPractice() : enterSoccerPractice()),
  () => (soccerState.active ? exitSoccerMatch() : enterSoccerMatch()),
);
initEndCountdown(); // 賽局結束倒數 chip（§5.3；arena / soccer 共用 endTime）
initBroadcastBanner(); // 老師廣播大字橫幅（獨立於 toast）
initRecordingSession(() => levelState.current, () => !!getStudentToken());
function chosenSceneEnv() {
  let stored: string | null = null;
  try {
    stored = sessionStorage.getItem(SceneEnvChoice.STORAGE_KEY);
  } catch {
    stored = null;
  }
  return SceneEnvChoice.read(location.search, stored);
}

function showSceneEnv(env: ReturnType<typeof chosenSceneEnv>): void {
  applySceneEnv(world.scene, env);
  document.body.dataset.sceneEnv = env;
}

bus.on('scene-env-selected', ({ env }) => {
  showSceneEnv(levelState.current?.sceneEnv ?? env);
});
bus.on('level-loaded', ({ level }) => {
  showSceneEnv(level.sceneEnv ?? chosenSceneEnv());
  const floor = level.floorImage;
  const floorUrl =
    floor && floor.startsWith('/api/levels/') ? `${API_BASE}${floor}` : null;
  applyLevelFloor(world.scene, floorUrl, level.floorSize, level.floorOffset);
  // 有場地底圖＝真實比例：機身縮到實際大小，才看得出場地多大
  droneVisual.setScaleFactor(CourseScale.droneScale(level));
  applyHomePadLook(world.scene, CourseScale.isReal(level));
});
// 離開關卡（進大亂鬥／足球／換關）：收起上一關地板與展場霧，避免貼圖晚到又把舊地板打開
bus.on('level-cleared', () => {
  applyLevelFloor(world.scene, null);
  droneVisual.setScaleFactor(1);
  applyHomePadLook(world.scene, false);
  showSceneEnv(chosenSceneEnv());
});
// 畫質自動調整：掉幀就降渲染解析度、順了再升回來（只動畫面，物理照樣 60Hz）。?governor=0 關掉
const governor = new FrameGovernor();
governor.enabled = FrameGovernor.enabledBy(location.search);
const nativeScaling = world.engine.getHardwareScalingLevel();
initFpsMeter(
  () => world.engine.getFps(),
  () => governor.renderScale,
); // ?fps=1 效能驗收後門（docs/perf-arena.md）
initOnboarding(); // 首次上手新手引導（在 initPlayer 之前掛好 player-ready 監聽）
initSceneEnvControl();
initScaleReferenceToggle(
  (on) => scaleReference.setEnabled(on),
  () => CourseScale.isReal(levelState.current),
);
initPlayer(rejoin); // 登入 / 改名 / 換房 / 被踢後重進；預覽模式在 initPlayer 內略過 WS

// 關卡授權 gate（enforce / demo 模式；open 或無 entitlement 時恆放行）
setInitialLevelResolver((levels, requested) =>
  canLoadLevel(requested) ? requested : firstAllowedLevelId(levels),
);
setLevelLoadGuard((levelId) => {
  if (canLoadLevel(levelId)) return true;
  const ent = loadEntitlement();
  if (ent?.mode === 'licensed') {
    toast('🔒 此關卡不在班級授權範圍內', 'warning');
  } else if (ent?.mode === 'demo') {
    toast('🔒 試玩版僅開放部分關卡，請登入班級帳號解鎖', 'warning');
  } else {
    toast('🔒 無法載入此關卡', 'warning');
  }
  return false;
});

const doToggleView = (): void => syncViewButton(cameraRig.toggleView());
// 進出足球會自動換視角（預設考證），按鈕文字跟著改
bus.on('camera-view-changed', () => syncViewButton(cameraRig.view()));
document.getElementById('view-btn')?.addEventListener('click', doToggleView);
PortraitChrome.init(); // 直式：先收起選單，虛擬搖桿才量得到縮後的區域
HudLayout.init(); // 儀表展開、右下活動選單、頂列彈出面板一次只開一個、儀表讓位搖桿
ProgramLayout.init(); // 程式模式：積木區寬度把手、直式手機分頁
registerJoystickLayout(() => TouchJoystickLayout.apply(document));
// 任務卡長高（換關、步驟變多）、場景大小改變（切程式分頁）、右上計分卡出現：搖桿重新讓位
{
  const relayoutSticks = (): void => TouchJoystickLayout.apply(document);
  const ro = new ResizeObserver(relayoutSticks);
  const stack = document.getElementById('task-stack');
  const scenePanel = document.getElementById('scene-panel');
  if (stack) ro.observe(stack);
  if (scenePanel) ro.observe(scenePanel);
  // 右上計分卡出現／消失：抬起的活動鈕不能壓到它
  for (const id of ['soccer-hud', 'arena-hud']) {
    const el = document.getElementById(id);
    if (el) ro.observe(el);
  }
}
initInputs({ toggleView: doToggleView });
TouchJoystickToggle.init();
initCalibrationOverlay(); // 搖桿校正精靈 overlay（在 initInputs 之後：狀態機已就緒）
initPadSettings();
initStickModeHelp(); // 實體搖桿的操作說明依握法畫（Mode 2 時和以前一樣）
initPadHint();
initPadUi();

// ---- Blockly 積木編輯器（生成碼經 window.__creaflyGetCode → runProgram 注入 CREAFLY 執行）----
initBlockly();

// window.CREAFLY：Blockly 生成碼的注入來源 + debug 入口
declare global {
  interface Window {
    CREAFLY: typeof CREAFLY_API & {
      runProgram: typeof runProgram;
      stopProgram: typeof stopProgram;
      loadLevel: typeof loadLevel;
      resetMission: typeof resetMission;
      setMode: typeof setMode;
      droneState: typeof droneState;
      /** debug：相機（headless 診斷用） */
      cameraRig: CameraRig;
      levelState: typeof levelState;
      arenaState: typeof arenaState;
      enterArena: typeof enterArena;
      exitArena: typeof exitArena;
      soccerState: typeof soccerState;
      practiceState: typeof practiceState;
      enterSoccerMatch: typeof enterSoccerMatch;
      exitSoccerMatch: typeof exitSoccerMatch;
      enterSoccerPractice: typeof enterSoccerPractice;
      exitSoccerPractice: typeof exitSoccerPractice;
      calibration: typeof calibration;
      gamepadConfig: typeof gamepadConfig;
      startCalibration: typeof startCalibration;
      endCalibration: typeof endCalibration;
      skipCalibStep: typeof skipCalibStep;
    };
  }
}
window.CREAFLY = {
  ...CREAFLY_API,
  runProgram,
  stopProgram,
  loadLevel,
  resetMission,
  setMode,
  droneState,
  cameraRig,
  levelState,
  // 大亂鬥 debug 入口（對齊 legacy 的 arena / enterArena / exitArena 匯出）
  arenaState,
  enterArena,
  exitArena,
  // ⚽ 足球 debug / headless 驗收入口
  soccerState,
  practiceState,
  enterSoccerMatch,
  exitSoccerMatch,
  enterSoccerPractice,
  exitSoccerPractice,
  // 校正精靈 debug / headless 驗收入口
  calibration,
  gamepadConfig,
  startCalibration,
  endCalibration,
  skipCalibStep,
};

// ---- 關卡資料 ----
void loadChapters();

const browserCaps = probeBrowserCapabilities();
if (!meetsMinimumPlayRequirements(browserCaps)) {
  setTimeout(
    () => toast('此瀏覽器可能無法執行 3D 模擬，請改用 Chrome / Edge / Safari 現行版', 'error'),
    600,
  );
}

// ---- 離線可玩：註冊 Service Worker（僅正式 build；docs/offline.md）----
initPwa();

// 虛擬搖桿有出現時才提示（桌機滑鼠預設沒有搖桿）
if (touchJoysticksShouldShow() && !sessionStorage.getItem('creafly_hint_shown')) {
  sessionStorage.setItem('creafly_hint_shown', '1');
  setTimeout(() => toast('👆 用畫面下方的兩根搖桿控制無人機'), 800);
}

// 回家按鈕（程式執行中不可用）
bus.on('program-running', ({ running }) => {
  const btn = document.getElementById('home-btn') as HTMLButtonElement | null;
  if (btn) btn.disabled = running;
});

// =============================================================================
// 固定時步主迴圈
// =============================================================================
const MAX_TICKS_PER_FRAME = 5;
let accumulator = 0;
let padUiPausedAcc = 0;
let lastTime = performance.now();
const prevSnap = { x: 0, y: 0.4, z: 0, yaw: 0 };
const currSnap = { x: 0, y: 0.4, z: 0, yaw: 0 };
const interpPos = new Vector3();

function snapshot(dst: typeof prevSnap): void {
  dst.x = droneState.position.x;
  dst.y = droneState.position.y;
  dst.z = droneState.position.z;
  dst.yaw = droneState.yaw;
}

function fixedTick(nowMs: number): void {
  // nowMs = 模擬時間（tick 計數推導，G-04 確定性）—— 判定 / 墨水 / 視覺動畫共用；
  // 牆鐘只在成績計時（levelElapsedMs）與多人伺服器對時使用
  // 輸入裝置輪詢（gamepad + 搖桿按鈕）
  tickInputDevices(isManualLocked());

  const controlFrame = collectControlFrame();
  // 足球手感只改這條推力（含選配無定高）；關卡與大亂鬥仍用原本的控制幀。
  // 足球開了真實物理：傾角與推力交給 realFlight，參數照手感檔與場地大小。
  const soccerOn = soccerState.active || practiceState.active;
  const soccerReal = soccerOn && realPhysicsOn();
  const feltFrame = applySoccerFeel(controlFrame, {
    enabled: soccerOn,
    locked: isManualLocked() || (soccerState.active && soccerControlsLocked()),
    real: soccerReal,
  });
  const soccerTune = soccerReal ? soccerRealTuning() : null;

  // 模式分派：大亂鬥 / 足球 tick 接管 ↔ 一般關卡（與伺服器重播共用 core/simTick）。
  // 各模式自己管邊界/判定/HUD，分身視覺在 arenaClones / soccerVisuals
  if (arenaState.active) {
    // 結算停留先鎖輸入、速度歸零，本 tick 的積分才不會再往前滑
    holdArenaFlight();
    // 大亂鬥鬼抓人：我是鬼 → 推力 ×GHOST_SPEED（非鬼時恆為 1）。
    // 真實物理：同一架飛機阻力變小，極速一樣 ×GHOST_SPEED（傾角、手感不變）
    tickFlightPhysics(feltFrame, arenaThrustScale(), RealFlight.faster(RealFlight.LEVEL, arenaThrustScale()));
    tickArena();
    arenaClones.tick();
  } else if (soccerState.active) {
    // ⚽ 多人足球：邊界 / 分身內插 / 機對機碰撞 / 進球偵測 / 計分 HUD
    tickFlightPhysics(feltFrame, 1, soccerTune);
    tickSoccerMatch();
    soccerVisuals.tick();
  } else if (practiceState.active) {
    // ⚽ 單人練習：邊界 / 正面穿門計分
    tickFlightPhysics(feltFrame, 1, soccerTune);
    tickSoccerPractice();
    soccerVisuals.tick();
  } else {
    tickRecordedLevel(nowMs, controlFrame);
  }

  // 視覺 tick（螺旋槳、傾斜、圈動畫、雲、假陰影、軌跡）
  droneVisual.tick();
  levelVisuals.tick(nowMs);
  world.tick(nowMs);
}

onV2Toggle((open) => {
  if (open) silenceMotorSound();
});

world.engine.runRenderLoop(() => {
  const now = performance.now();
  if (isV2Open()) {
    // V2 全螢幕蓋在上面：整個模擬器停下（不 tick、不渲染、不讀搖桿），關掉後從原狀態繼續、不補時間
    lastTime = now;
    accumulator = 0;
    return;
  }
  const scale = governor.onFrame(now);
  if (scale !== null) world.engine.setHardwareScalingLevel(nativeScaling / scale);
  if (flags.paused) {
    // 暫停中：不累積時間、不 tick（物理 / motion plan / 判定全部凍結），畫面照常渲染。
    // 仍以 60Hz 讀搖桿，否則暫停 overlay 無法用 A / START 繼續、也無法移動焦點。
    padUiPausedAcc += now - lastTime;
    lastTime = now;
    accumulator = 0;
    if (padUiPausedAcc > TICK_MS * 5) padUiPausedAcc = TICK_MS;
    while (padUiPausedAcc >= TICK_MS) {
      tickInputDevices(true);
      padUiPausedAcc -= TICK_MS;
    }
  } else {
    padUiPausedAcc = 0;
    accumulator += now - lastTime;
    lastTime = now;
  }

  let ticks = 0;
  // 同一畫面內連跑的 tick 之間不會排空微任務（程式 async 指令鏈的推進時點）→ 錄製下來供重播對齊
  const frameMark = beginFrame();
  while (accumulator >= TICK_MS && ticks < MAX_TICKS_PER_FRAME) {
    snapshot(prevSnap);
    advanceSimTick();
    setInFixedTick(true);
    try {
      fixedTick(simNowMs());
    } finally {
      setInFixedTick(false);
    }
    snapshot(currSnap);
    accumulator -= TICK_MS;
    ticks++;
  }
  endFrame(frameMark);
  if (ticks === MAX_TICKS_PER_FRAME) accumulator = 0; // spiral of death 保護

  // 渲染插值：prev/current lerp by alpha
  const alpha = Math.min(accumulator / TICK_MS, 1);
  interpPos.set(
    prevSnap.x + (currSnap.x - prevSnap.x) * alpha,
    prevSnap.y + (currSnap.y - prevSnap.y) * alpha,
    prevSnap.z + (currSnap.z - prevSnap.z) * alpha,
  );
  const interpYaw = prevSnap.yaw + (currSnap.yaw - prevSnap.yaw) * alpha;

  const bodyVisible = cameraRig.update(interpPos, interpYaw);
  droneVisual.setVisible(bodyVisible);
  droneVisual.render(interpPos, interpYaw);
  soccerVisuals.present(interpPos.x, interpPos.y, interpPos.z, interpYaw, bodyVisible);

  updateHudFrame();
  updatePhysicsHud();
  tickMotorSound(now);
  world.scene.render();
});

// ---- 視窗大小適配 ----
window.addEventListener('resize', () => world.engine.resize());
new ResizeObserver(() => world.engine.resize()).observe(canvas);

console.log('%c[CREAFLY] Babylon.js 模擬器啟動', 'color:#00A3E0;font-weight:bold');
