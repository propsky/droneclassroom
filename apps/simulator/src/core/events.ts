// 型別化 event bus — 核心層對外發事件的唯一通道。
// core 不碰 DOM、不碰 Babylon；render/ 與 ui/ 訂閱這裡的事件做視覺與介面更新。
import type { ArenaServerMsg, SoccerServerMsg, LevelDef, RoomInfo, RoomRejectedMsg, SceneEnv } from '@creafly/shared';

export type ToastKind = '' | 'success' | 'error' | 'warning';
export type SoundName = 'ring' | 'bump' | 'stop' | 'complete' | 'pop' | 'beep' | 'go';

export interface CoreEventMap {
  /** 顯示一則 toast（節流/樣式由 UI 決定） */
  'toast': { text: string; kind: ToastKind };
  /** 狀態列文字（HUD 的「狀態」欄位） */
  'state-hud': { text: string };
  /** 播放程式生成音效 */
  'sound': { name: SoundName };
  /** 三章關卡資料就緒（UI 建關卡選單用） */
  'levels-ready': { levels: LevelDef[] };
  /** 關卡載入完成（render 重建關卡物件、UI 重設 HUD） */
  'level-loaded': { level: LevelDef };
  /** 學生切換教室／展場背景（關卡 JSON 有 sceneEnv 時那一關仍以關卡為準） */
  'scene-env-selected': { env: SceneEnv };
  /** 顯示關卡說明 overlay */
  'level-intro': { level: LevelDef };
  /** 學生按「開始」→ 關閉 intro */
  'level-armed': { level: LevelDef };
  /** 暫停 / 繼續（UI 顯示暫停 overlay、切換按鈕態） */
  'level-paused': { paused: boolean };
  /** 玩家登入完成（含重整自動登入）— 新手引導的觸發條件之一 */
  'player-ready': Record<string, never>;
  /** 老師鎖定 / 解鎖關卡選擇（UI 停用關卡選單） */
  'level-lock': { locked: boolean };
  /** 授權能力包更新（welcome / room_joined 後；UI 重刷關卡選單鎖定狀態） */
  'entitlement-updated': Record<string, never>;
  /** 3-2-1 倒數：n=3,2,1；n=0 表示 GO */
  'countdown': { n: number };
  /** 倒數中途被作廢（切關、進足球／大亂鬥）：畫面上的數字要收掉 */
  'countdown-cancelled': Record<string, never>;
  /** 穿過一個圈 */
  'ring-passed': { index: number; collected: number; total: number };
  /** 重置：圈的通過狀態清掉，外觀回到第一圈 */
  'rings-reset': Record<string, never>;
  /** faceYaw 圈的對準狀態改變（render 變綠用） */
  'ring-face': { index: number; aligned: boolean };
  /** 完成一個 pass zone 步驟 */
  'zone-passed': { index: number; done: number; total: number };
  /** 戳破一顆氣球 */
  'balloon-popped': { index: number; collected: number; total: number };
  /** returnHome 關卡的引導階段 */
  'return-home': { phase: 'pending' | 'return' | 'land' | 'done' };
  /** 過關（手動或程式模式皆會發；net 層據此上報老師） */
  'level-complete': {
    levelId: string;
    timeMs: number;
    inputLog?: import('@creafly/shared').InputRecordingV2;
    replayHash?: string;
  };
  /** 計時真正起算（按開始 / 倒數結束）— net 層據此送 level_start 校正伺服器防作弊觀察起點 */
  'level-timing-started': { levelId: string };
  /** 手動 ↔ 程式模式切換 */
  'mode-changed': { mode: 'manual' | 'program' };
  /** SIM / REAL 執行模式切換（M-01） */
  'execution-mode-changed': { mode: import('@creafly/shared').ExecutionMode; status: import('@creafly/shared').ExecutionRuntimeStatus };
  /** 程式開始 / 結束執行 */
  'program-running': { running: boolean };
  /** 清除飛行軌跡線 */
  'trail-clear': Record<string, never>;
  /** 撞牆／障礙／落地夠快（core/impact.ts）：畫面跳「撞擊 3.2 m/s」 */
  'impact': { speed: number; surface: import('./impact').ImpactSurface };
  /** 要停留的任務點：已待了幾秒（held）／要幾秒（need）；slowEnough = 速度有沒有夠慢 */
  'zone-hold': { index: number; held: number; need: number; slowEnough: boolean };
  /** 真實物理撞太快 → 墜毀（core/crashRewind.ts）；freezeSec 秒後自動倒回 backSec 秒前 */
  'crash': { speed: number; surface: import('./impact').ImpactSurface; freezeSec: number; backSec: number };
  /** 墜毀後倒回（seconds：實際倒回幾秒；0 = 沒有記錄，回到起飛墊） */
  'rewind': { seconds: number };
  /** 老師改了活動（大亂鬥／足球）的物理設定 */
  'activity-physics-changed': { activity: import('@creafly/shared').ActivityKind };
  /** 真實物理細項開關改了（含關卡強制的變動） */
  'real-options-changed': Record<string, never>;
  /** 簡易物理 ↔ 真實物理切換（core/physics.ts setFlightPhysics） */
  'physics-changed': { physics: import('@creafly/shared').FlightPhysics };
  // ---- 畫畫教室（core/pen.ts → render/ink.ts + ui）----
  /** 開新一段墨水 stroke（下筆 / 換色 / 段滿接續） */
  'ink-stroke-start': { id: number; color: string };
  /** 進行中 stroke 新增一個取樣點 */
  'ink-point': { id: number; x: number; y: number; z: number };
  /** 清除所有墨水（載入 / 離開關卡） */
  'ink-clear': Record<string, never>;
  /** 筆色改變（UI 筆色選擇列同步高亮） */
  'pen-color-changed': { color: string };
  // ---- 多人（net/ws.ts ↔ multiplayer/arena.ts）----
  /** WS 連上（含重連成功；arena 據此補送 arena_join） */
  'ws-connected': Record<string, never>;
  // ---- 房間（net/ws.ts ↔ ui/overlays.ts 登入 modal / header 房間標籤）----
  /** register 通過、成功進房（含重連後再進）：UI 收 modal、顯示房間標籤 */
  'room-joined': { room: RoomInfo };
  /** 進房被拒：登入 modal 顯示對應文案、讓使用者改房間碼 / 密碼 */
  'room-rejected': { reason: RoomRejectedMsg['reason'] };
  /** 被老師關房 / 踢出（room_closed 或 close code 4001）：退出多人模式、回登入 modal、不自動重連 */
  'room-left': { reason: 'closed' | 'kicked' };
  /** 登出學生帳號（ui/overlays.ts 頭像下拉）：net/ws.ts 收到後斷線、不自動重連（回訪客要重送登入表單） */
  'student-logout': Record<string, never>;
  /** 學生歷史進度更新（progress_sync 下發或 complete_ack 本地併入）：UI 重畫關卡選單勾勾（資料在 net/progressQueue.ts 的 progressState） */
  'progress-updated': Record<string, never>;
  /** 老師廣播訊息（show_message）→ ui/broadcastBanner.ts 大字橫幅（獨立於 toast，不被系統訊息蓋掉） */
  'broadcast-message': { text: string };
  /** 伺服器 arena_* 訊息（ws 只分派、不處理） */
  'arena-message': { msg: ArenaServerMsg };
  /** 進入大亂鬥（render 建場地、UI 切 HUD） */
  'arena-entered': Record<string, never>;
  /** 場地切換（伺服器權威；render/playground 據此載入 / 卸下 glb 場景與網格碰撞） */
  'arena-field-changed': { field: 'grid' | 'playground' };
  /** 離開大亂鬥（render 清分身/氣球、UI 還原） */
  'arena-exited': Record<string, never>;
  /** 清除目前關卡（進大亂鬥時停用一般關卡判定與物件） */
  'level-cleared': Record<string, never>;
  // ---- ⚽ 足球（soccer/practice.ts、multiplayer/soccer.ts ↔ render/soccerField.ts）----
  /**
   * 遊戲模式接管（保留型別）。實際互斥改由 GameSession.enter／exit 負責，
   * 各模式用 GameSession.onExit 登記退出，不再靠這個事件互相呼叫。
   */
  'mode-takeover': { mode: 'arena' | 'soccer-practice' | 'soccer-match' | 'level' };
  /** 伺服器 soccer_* 訊息（ws 只分派、不處理） */
  'soccer-message': { msg: SoccerServerMsg };
  /** 進入足球模式（render 建場地 / 球門碰撞 / 球形保護框；UI 切 HUD） */
  'soccer-entered': { variant: 'practice' | 'match' };
  /** 伺服器下發的場地定義生效（值在 soccer/field.ts；render 據此重建場地與門環） */
  'soccer-field-changed': Record<string, never>;
  /** 離開足球模式（render 清場地與分身、還原機體大小） */
  'soccer-exited': Record<string, never>;
  /** 窄邊定點視角切換：sign = 站哪個 z 端往場內看（+1 / -1）；null = 還原跟隨視角 */
  'soccer-view-changed': { sign: number | null };
  /**
   * 相機模式切換（跟隨／全場／考證／第一人稱）。
   * 足球前景半透明聽這個：離開全場或考證要還原不透明。
   */
  'camera-view-changed': { mode: 'follow' | 'team' | 'exam' | 'fpv' };
  /** 練習 P-5 假人（球形；位置每 tick 更新。碰撞在 practice，用護罩半徑） */
  'soccer-dummies-changed': { spheres: { x: number; y: number; z: number; r: number }[] };
  // ---- 搖桿校正精靈（input/calibration.ts → ui/calibrationOverlay.ts）----
  /** 顯示 / 隱藏校正 overlay */
  'calib-show': { show: boolean };
  /**
   * 精靈每一拍的完整畫面。狀態機不碰 DOM，overlay 只照這份畫。
   * 時間只會推進「放開」；對應要等使用者按「就用這個」。
   */
  'calib-view': {
    stepId: string;
    stepIdx: number;
    total: number;
    label: string;
    hint: string;
    done: boolean;
    /** Mode 2 只決定圖上哪一手 */
    diagram: 'left' | 'right' | 'none';
    modeNote: string;
    letGo: { pct: number; remainSec: number } | null;
    seenText: string | null;
    alsoSeenText: string | null;
    confirmLabel: string;
    showConfirm: boolean;
    showSkip: boolean;
    /** 解鎖步的跳過要和「就用這個」一樣明顯 */
    skipProminent: boolean;
    showUsePartial: boolean;
    showHandsOff: boolean;
    showPicks: boolean;
    idleHint: string | null;
    occupiedHint: string | null;
    motionHint: string | null;
    extraHint: string | null;
    mismatchHint: string | null;
    missingAxesNote: string | null;
    hatNote: string;
    focus: { kind: 'axis' | 'button'; index: number } | null;
    axes: {
      index: number;
      deviceLabel: string;
      radioLabel: string;
      raw: number;
      delta: number;
      span: number;
      tag: string;
    }[];
    buttons: { index: number; pressed: boolean; changed: boolean }[];
    summaryLines: string[];
  };
  /**
   * 通道對應表面板。狀態機不碰 DOM。
   * 精簡只列必要列；專業才帶死區、行程、曲線與原始通道。
   */
  'calib-map': {
    detail: 'simple' | 'pro';
    listening: string | null;
    guiding: boolean;
    status: string;
    missingAxesNote: string | null;
    hatNote: string;
    deadzone: number;
    expo: number;
    /** 握法（1 日本手、2 美國手、3 中國手）：只影響提示和「套用」用哪組手把預設 */
    stickMode: 1 | 2 | 3;
    rows: {
      id: string;
      label: string;
      group: 'stick' | 'arm' | 'switch';
      deviceLabel: string;
      radioLabel: string;
      sourceText: string;
      /** 例：「左手上下」（握法）、「撥過去暫停」；沒有就空字串 */
      hint: string;
      reversed: boolean;
      /** 反向對這一列有沒有作用（暫停綁按鈕時沒有） */
      canReverse: boolean;
      bar: number;
      rawText: string;
      centerText: string;
      rangeText: string;
      listening: boolean;
      optional: boolean;
      canEndpoint: boolean;
      endpointOn: boolean;
    }[];
    rawAxes: { deviceLabel: string; radioLabel: string; raw: number; delta: number }[];
  };
  /** 校正結束（saved = 是否儲存套用） */
  'calib-ended': { saved: boolean };
  /** 實體搖桿 / BLE 連線狀態變化（設定面板、連線提示訂閱） */
  'pad-connection': { kind: 'gamepad' | 'ble'; connected: boolean; label?: string };
}

type Handler<T> = (payload: T) => void;

export class EventBus<M> {
  private handlers = new Map<keyof M, Set<Handler<never>>>();

  on<K extends keyof M>(type: K, fn: Handler<M[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(fn as Handler<never>);
    return () => set.delete(fn as Handler<never>);
  }

  /** 目前登記的處理器總數（測試用來確認換關沒有一直疊監聽器） */
  handlerCount(): number {
    let n = 0;
    for (const set of this.handlers.values()) n += set.size;
    return n;
  }

  emit<K extends keyof M>(type: K, payload: M[K]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const fn of set) {
      try {
        (fn as Handler<M[K]>)(payload);
      } catch (e) {
        // 訂閱者出錯不可拖垮核心迴圈
        console.error(`[events] handler for "${String(type)}" threw:`, e);
      }
    }
  }
}

/** 全域單例：核心 → 渲染/UI 的事件匯流排 */
export const bus = new EventBus<CoreEventMap>();

export function toast(text: string, kind: ToastKind = ''): void {
  bus.emit('toast', { text, kind });
}

export function stateHud(text: string): void {
  bus.emit('state-hud', { text });
}

export function sound(name: SoundName): void {
  bus.emit('sound', { name });
}
