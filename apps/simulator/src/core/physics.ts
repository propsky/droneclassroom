// 固定時步物理（60Hz tick）— 每 tick 語意與 legacy 每幀完全相同。
// 手動：velocity += 推力 → position += velocity → velocity *= DRAG。不推桿即懸停（無重力）。
// 選配的真實物理（剛體四軸：馬達、姿態迴路、重力）在 realFlight.ts，所有模式都能開，見 setFlightPhysics。
import {
  droneState,
  flags,
  realFlight,
  resetRealFlight,
  HOME_POSITION,
  THRUST,
  MANUAL_LIFT,
  DRAG,
  DRONE_RADIUS,
  CEILING_Y,
  forwardVec,
  rightVec,
  copyVec3,
  lenVec3,
  distVec3,
  type Vec3,
} from './droneState';
import { FlightArea, type FlightBounds, type FlightPhysics, type RealFlightOptions } from '@creafly/shared';
import { bus, toast, sound, stateHud } from './events';
import { SimpleBackend, type PhysicsBackend } from './physicsBackend';
import { recordAction } from './inputRecorder';
import { RealFlight, type RealFlightTuning } from './realFlight';
import { ImpactWatch } from './impact';
import { CrashRewind } from './crashRewind';
import { RealOptions } from './realOptions';

/** 一個 tick 的手動控制輸入（鍵盤 / 虛擬搖桿 / 實體搖桿 疊加後的語意軸） */
export interface ControlFrame {
  /** 垂直推力倍率（+1 = 一份 MANUAL_LIFT 向上；可疊加超過 1） */
  lift: number;
  /** 前後推力倍率（+1 = 一份 THRUST 向機頭方向） */
  forward: number;
  /** 左右推力倍率（+1 = 一份 THRUST 向機身右方） */
  right: number;
  /** 本 tick 的 yaw 增量（弧度；正 = 左轉） */
  yawDelta: number;
  /** 是否觸發起飛（地面按上升） */
  wantsTakeoff: boolean;
  /** 有任何輸入（解除緊急停止用） */
  anyInput: boolean;
}

/** 實心障礙（AABB）碰撞資料 — 由 level 載入時填入 */
export interface SolidObstacle {
  x: number;
  y: number;
  z: number;
  half: number;
}

// ---- 碰撞後端（見 core/physicsBackend.ts 的設計說明）----
// SimpleBackend：純 TS AABB 推出，永遠啟用（一般關卡 / 大亂鬥掩體）。
// meshBackend：需要三角網格碰撞的場景（playground glb / 之後的足球）才掛上（Havok），
//              與 SimpleBackend 共存 —— AABB 障礙與網格同時生效。
const simpleBackend = new SimpleBackend();
let meshBackend: PhysicsBackend | null = null;
let meshRadius = DRONE_RADIUS;

/**
 * 掛上 / 卸下網格碰撞後端（render/havokBackend；未來 Rust-WASM 同介面）。
 * radius：網格碰撞用的球半徑 — 預設機身 DRONE_RADIUS；
 * 足球模式傳 SOCCER_BALL_R（球形保護框半徑，對齊 legacy resolveBVHCollision）。
 */
export function setMeshCollisionBackend(
  backend: PhysicsBackend | null,
  radius: number = DRONE_RADIUS,
): void {
  meshBackend = backend;
  meshRadius = radius;
}

/** 是否還掛著網格碰撞（playground / 足球離場後應為 false） */
export function meshCollisionActive(): boolean {
  return meshBackend !== null;
}

export function setSolidObstacles(list: SolidObstacle[]): void {
  simpleBackend.clear();
  list.forEach((o, i) =>
    simpleBackend.addStaticBox(
      `obstacle:${i}`,
      { x: o.x, y: o.y, z: o.z },
      { x: o.half, y: o.half, z: o.half },
    ),
  );
}

/** 撞牆提示只在剛撞上那一下（貼著推不重複跳） */
const wallImpact = new ImpactWatch();

/** 計時開始（錄製起點）：清掉墜毀倒回的路徑與「貼著牆」狀態，伺服器重播從同樣的乾淨狀態開始 */
export function resetCrashTracking(): void {
  CrashRewind.reset();
  wallImpact.reset();
}
bus.on('level-timing-started', resetCrashTracking);

// 飛行範圍（關卡 flightBounds）：null＝不限。由 level 載入時設定，離開關卡清掉。
let flightBounds: FlightBounds | null = null;
let boundsHintAt = 0;

export function setFlightBounds(bounds: FlightBounds | null): void {
  flightBounds = bounds;
}

export function currentFlightBounds(): FlightBounds | null {
  return flightBounds;
}

/** 目前註冊的實心 AABB 數量（離場後應為 0，或等於新關卡的實心障礙數） */
export function solidObstacleCount(): number {
  return simpleBackend.size();
}

/** 緊急停止（空中按 Space）：凍結、速度歸零；任何輸入解凍 */
export function emergencyStop(): void {
  recordAction({ a: 'estop' });
  if (droneState.isGrounded || droneState.returning || !droneState.isFlying) return;
  droneState.frozen = true;
  droneState.velocity.x = droneState.velocity.y = droneState.velocity.z = 0;
  toast('🛑 緊急停止 — 推桿恢復飛行', 'warning');
  sound('stop');
}

/**
 * 手動模式：套用一個 tick 的控制輸入（呼叫端已確認未被鎖定）。
 * thrustScale：推力倍率（預設 1；鬼抓人「鬼」= GHOST_SPEED，由 multiplayer/arena 提供）。
 */
export function applyManualControls(frame: ControlFrame, thrustScale = 1): void {
  // 凍結中：有輸入才解凍，否則什麼都不做
  if (droneState.frozen) {
    if (!frame.anyInput) return;
    droneState.frozen = false;
    toast('▶ 恢復飛行', 'success');
  }
  if (droneState.returning) return;

  // 起飛：地面按上升
  if (frame.wantsTakeoff && droneState.isGrounded) {
    droneState.isGrounded = false;
    droneState.isFlying = true;
  }

  const thrust = THRUST * thrustScale;
  const lift = MANUAL_LIFT * thrustScale;

  // 升降（起飛前也作用；地板 clamp 會擋住）
  if (frame.lift !== 0) droneState.velocity.y += frame.lift * lift;

  if (droneState.isFlying) {
    if (frame.forward !== 0) {
      const f = forwardVec(droneState.yaw);
      droneState.velocity.x += f.x * thrust * frame.forward;
      droneState.velocity.z += f.z * thrust * frame.forward;
    }
    if (frame.right !== 0) {
      const r = rightVec(droneState.yaw);
      droneState.velocity.x += r.x * thrust * frame.right;
      droneState.velocity.z += r.z * thrust * frame.right;
    }
    if (frame.yawDelta !== 0) droneState.yaw += frame.yawDelta;
  }
}

/** 積分 + 阻力 + 地板碰撞（手動模式每 tick 呼叫） */
export function integrate(): void {
  const p = droneState.position;
  const v = droneState.velocity;
  p.x += v.x;
  p.y += v.y;
  p.z += v.z;
  v.x *= DRAG;
  v.y *= DRAG;
  v.z *= DRAG;
  if (lenVec3(v) < 0.001) v.x = v.y = v.z = 0;
  touchFloor(false);
  stopAtCeiling();
}

/**
 * 地板：y < 0.4 落地。下降速度夠大才記硬著陸（足球墜機）；輕點落地不算。
 * stopAll：真實物理落地連水平速度一起停（簡易物理只停 y，與 legacy 相同）。
 */
function touchFloor(stopAll: boolean): void {
  const p = droneState.position;
  const v = droneState.velocity;
  if (p.y < HOME_POSITION.y) {
    const wasFlying = droneState.isFlying;
    if (wasFlying && v.y < -0.08) droneState.hardLanding = true;
    const mps = wasFlying ? ImpactWatch.floor(-v.y) : null;
    if (mps !== null) bus.emit('impact', { speed: mps, surface: 'floor' });
    p.y = HOME_POSITION.y;
    v.y = 0;
    if (stopAll) v.x = v.z = 0;
    droneState.isGrounded = true;
    droneState.isFlying = false;
    if (wasFlying) sound('bump'); // 撞地音效
    // 真實物理摔太重：墜毀（停在原地，等一下倒回）
    if (mps !== null) CrashRewind.onImpact(mps, 'floor');
  }
}

/** 天花板：撞頂停住（不彈、不掉），提示節流避免每 tick 洗版 */
function stopAtCeiling(): void {
  const p = droneState.position;
  const v = droneState.velocity;
  if (p.y > CEILING_Y) {
    p.y = CEILING_Y;
    if (v.y > 0) v.y = 0;
    const now = performance.now();
    if (now - ceilingHintAt > 2000) {
      ceilingHintAt = now;
      toast(`已到最高高度 ${CEILING_Y}m，往下飛吧`, 'warning');
    }
  }
}

let ceilingHintAt = 0;

// =============================================================================
// 真實物理（剛體四軸）— 選配；模型見 realFlight.ts、docs/flight-physics.md
// =============================================================================

/**
 * 這一 tick 該不該走真實物理：開了真實物理就是。一般關卡（含伺服器重播，那時沒有場次 = idle）、
 * 足球、大亂鬥都吃；手動、程式模式、自動回家也都吃（程式與回家改成位置追蹤，見 realFlight.track）。
 */
export function realPhysicsOn(): boolean {
  return flags.physics === 'real';
}

/**
 * 切換簡易 ↔ 真實物理。錄製中會記成一個操作，伺服器重播在同一 tick 切換，照樣驗證得了。
 * 空中切進真實物理從懸停接手，不會一切就掉。
 */
export function setFlightPhysics(mode: FlightPhysics): void {
  if (flags.physics === mode) return;
  // 教真實物理的關卡、老師鎖了物理的活動：不能切到別的（線上與重播都擋，竄改錄製也沒用）
  const forcedMode = RealOptions.forcedPhysics();
  if (forcedMode && mode !== forcedMode) {
    toast(
      RealOptions.activityKind()
        ? `老師已把這個活動固定成${forcedMode === 'real' ? '真實' : '簡易'}物理`
        : '這一關要用真實物理，離開這關才能切回簡易',
      'warning',
    );
    return;
  }
  recordAction({ a: 'physics', physics: mode });
  flags.physics = mode;
  if (mode === 'real') RealFlight.enter();
  else {
    droneState.attitudePitch = null;
    droneState.attitudeRoll = null;
  }
  RealFlight.resetTrack();
  bus.emit('physics-changed', { physics: mode });
}

/**
 * 改真實物理的細項開關（學生的設定）。錄製中記成操作，伺服器重播同一 tick 改。
 * 關卡強制的項目照關卡（RealOptions.effective 疊上去），這裡改不動。
 */
export function setRealOptions(opts: RealFlightOptions): void {
  const prev = RealOptions.user();
  RealOptions.setUser(opts);
  const next = RealOptions.user();
  if (JSON.stringify(prev) === JSON.stringify(next)) return;
  recordAction({ a: 'realOpts', realOpts: { ...next } });
  // 定高輔助一開一關：從現在的高度接手，不會突然衝
  if (prev.altHold !== next.altHold && droneState.isFlying && flags.physics === 'real') {
    realFlight.holdOn = 1;
    realFlight.holdY = droneState.position.y;
    realFlight.iVz = 0;
  }
  bus.emit('real-options-changed', {});
}

/** 真實物理的操控。frame 為 null = 手動被鎖（倒數等）：手動油門不動、傾角回平 */
export function applyRealControls(frame: ControlFrame | null, tune?: RealFlightTuning): void {
  if (droneState.frozen) {
    if (!frame?.anyInput) return;
    droneState.frozen = false;
    RealFlight.hover();
    toast('▶ 恢復飛行', 'success');
  }
  RealFlight.control(frame, tune);
}

/** 真實物理的積分（剛體 8 個子步）＋地板、天花板。急停中原地懸住（像空拍機的暫停鍵），不受重力 */
export function integrateReal(tune?: RealFlightTuning): void {
  if (droneState.frozen) return;
  if (!RealFlight.step(tune)) return;
  const wasFlying = droneState.isFlying;
  touchFloor(true);
  if (wasFlying && droneState.isGrounded) RealFlight.landed();
  stopAtCeiling();
}

/** 程式模式：位置由 motion plan 控制，只做地板 / 天花板保護 */
export function floorProtect(): void {
  if (droneState.position.y < HOME_POSITION.y) {
    droneState.position.y = HOME_POSITION.y;
  }
  if (droneState.position.y > CEILING_Y) {
    droneState.position.y = CEILING_Y;
  }
}

/**
 * 靜態體碰撞（每 tick、兩種模式都跑）：drone 視為半徑 DRONE_RADIUS 的球。
 * 1. SimpleBackend：AABB 沿最小穿透軸推出、該軸速度歸零（對齊 legacy L3295–3317）＋撞擊音效。
 * 2. meshBackend（有掛才跑）：三角網格推出，只消掉撞進去的法向速度、沿牆加摩擦，
 *    快速移動時切小步防穿模（render/havokBackend.ts、meshContact.ts；不再像 legacy 整個 ×0.4）。
 *    該路徑刻意不播音效（沿結構滑行時每 tick 都接觸，會吵）。
 */
export function resolveObstacleCollisions(): void {
  const p = droneState.position;
  const v = droneState.velocity;
  const box = simpleBackend.resolveCollisions(p, v, DRONE_RADIUS);
  if (box.bumped && droneState.isFlying) sound('bump');
  const mesh = meshBackend ? meshBackend.resolveCollisions(p, v, meshRadius) : null;
  const mps = wallImpact.wall(
    box.bumped || (mesh?.bumped ?? false),
    Math.max(box.impact, mesh?.impact ?? 0),
  );
  if (mps !== null && droneState.isFlying) {
    bus.emit('impact', { speed: mps, surface: 'wall' });
    CrashRewind.onImpact(mps, 'wall');
  }
  // 地板 / 天花板護欄（碰撞 QA 6e / 3d 復現）：方塊底離地 < 球半徑（或頂離天花板 < 球半徑）
  // 且高速切入時，AABB 最小穿透軸會選 y、把機身推到地板下 / 天花板上；下一 tick integrate 再 clamp
  // 回來 → 兩個 clamp 每 tick 打架：位置在 0.3↔0.4 抖、還被 integrate 誤判「落地」（isFlying 變 false）。
  // 這裡只修位置（不動速度 / 起降狀態、不播音效）：推出後的位置永遠不低於地板、不高於天花板。
  if (p.y < HOME_POSITION.y) p.y = HOME_POSITION.y;
  else if (p.y > CEILING_Y) p.y = CEILING_Y;
  // 飛行範圍：最後才推，障礙推出後也不會跑到框外。手動、程式兩種模式都擋。
  if (flightBounds && FlightArea.keepInside(p, v, flightBounds, DRONE_RADIUS) && droneState.isFlying) {
    const now = performance.now();
    if (now - boundsHintAt > 2000) {
      boundsHintAt = now;
      toast('已到場地邊界，往回飛吧', 'warning');
    }
  }
}

// =============================================================================
// 自動駕駛（回家 / 自動降落）— 3 秒 easeInOut tween，期間鎖手動輸入
// =============================================================================
interface AutoPlan {
  from: Vec3;
  to: Vec3;
  fromYaw: number;
  toYaw: number;
  elapsed: number;
  duration: number;
  landOnDone: boolean;
  doneToast: string;
  /** 真實物理回家：先在原高度飛回去、到了才開始下降。這是開始下降時的 elapsed（ms） */
  descendAt?: number;
}

let autoPlan: AutoPlan | null = null;

export const easeInOut = (t: number): number => {
  if (t < 0.5) return 2 * t * t;
  const u = -2 * t + 2;
  return 1 - (u * u) / 2; // 乘法取代 Math.pow(u,2)：pow 未被規格保證正確捨入
};

/** 真實物理時自動駕駛追的參考點（tween 推這個，飛控追它） */
const autoRef = { position: { x: 0, y: 0, z: 0 }, yaw: 0 };
/** 參考軌跡跑完後，最多再等飛機這麼久（擋住了也不會卡死） */
const AUTO_SETTLE_MS = 4000;

/** 搖桿起飛鍵：地面上直接切成飛行狀態（回傳是否有起飛，供 UI 提示） */
export function padTakeoff(): boolean {
  recordAction({ a: 'takeoff' });
  if (!droneState.isGrounded) return false;
  if (realPhysicsOn()) {
    // 真實物理：起飛鍵 = 把油門推到比懸停多一點，推力上來才離地
    RealFlight.takeoff();
    return true;
  }
  droneState.isGrounded = false;
  droneState.isFlying = true;
  return true;
}

/** 一鍵飛回起飛墊（機頭轉回 0） */
export function goHome(): void {
  recordAction({ a: 'home' });
  if (droneState.returning) return;
  const d = distVec3(droneState.position, HOME_POSITION);
  if (droneState.isGrounded && d < 0.5) {
    toast('🏠 已經在起飛墊上了');
    return;
  }
  droneState.returning = true;
  droneState.frozen = false;
  // 真實物理有慣性：交給飛控從目前速度接手；簡易物理照舊直接停住
  if (!realPhysicsOn()) droneState.velocity.x = droneState.velocity.y = droneState.velocity.z = 0;
  RealFlight.resetTrack();
  // 朝向 0：取最短方向
  let yawDiff = droneState.yaw % (Math.PI * 2);
  while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
  while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
  autoPlan = {
    from: { ...droneState.position },
    to: { ...HOME_POSITION },
    fromYaw: droneState.yaw,
    toYaw: droneState.yaw - yawDiff,
    elapsed: 0,
    duration: 3000,
    landOnDone: true,
    doneToast: '🏠 到家了',
  };
  toast('🏠 回家中…', 'success');
}

/** 搖桿降落鍵：原地垂直降落（1.5 秒） */
export function autoLand(): void {
  recordAction({ a: 'land' });
  if (droneState.returning || !droneState.isFlying) return;
  droneState.returning = true;
  if (!realPhysicsOn()) droneState.velocity.x = droneState.velocity.y = droneState.velocity.z = 0;
  RealFlight.resetTrack();
  autoPlan = {
    from: { ...droneState.position },
    to: { x: droneState.position.x, y: HOME_POSITION.y, z: droneState.position.z },
    fromYaw: droneState.yaw,
    toYaw: droneState.yaw,
    elapsed: 0,
    duration: 1500,
    landOnDone: true,
    doneToast: '🛬 已降落',
  };
}

/** 自動駕駛結束：落地狀態、清掉計畫、提示 */
function finishAutopilot(plan: AutoPlan): void {
  if (plan.landOnDone) {
    droneState.isFlying = false;
    droneState.isGrounded = true;
    resetRealFlight(); // 真實物理：降落後油門歸零，不會一落地又自己飛起來
  }
  droneState.returning = false;
  toast(plan.doneToast, 'success');
  stateHud('待命');
  autoPlan = null;
}

/** 每 tick 推進自動駕駛 plan（簡易物理：直接移動飛機） */
export function tickAutopilot(dtMs: number): void {
  if (!autoPlan) return;
  autoPlan.elapsed += dtMs;
  const t = Math.min(autoPlan.elapsed / autoPlan.duration, 1);
  const e = easeInOut(t);
  const { from, to, fromYaw, toYaw } = autoPlan;
  droneState.position.x = from.x + (to.x - from.x) * e;
  droneState.position.y = from.y + (to.y - from.y) * e;
  droneState.position.z = from.z + (to.z - from.z) * e;
  droneState.yaw = fromYaw + (toYaw - fromYaw) * e;
  if (t >= 1) {
    copyVec3(droneState.position, autoPlan.to);
    droneState.yaw = autoPlan.toYaw;
    droneState.velocity.x = droneState.velocity.y = droneState.velocity.z = 0;
    finishAutopilot(autoPlan);
  }
}

/**
 * 真實物理的自動駕駛：同一條 tween 改成參考軌跡，飛控（RealFlight.track）去追。
 * 回家像空拍機：先在原高度飛回起飛墊上方、停穩了才往下降；原地降落直接下降。
 * 降落的參考點設在地板下一點，飛機才會真的碰到地；落地才算完成。
 */
export function tickAutopilotReal(dtMs: number, tune?: RealFlightTuning): void {
  const plan = autoPlan;
  if (!plan) return;
  plan.elapsed += dtMs;
  const t = Math.min(plan.elapsed / plan.duration, 1);
  const e = easeInOut(t);
  const { from, to, fromYaw, toYaw } = plan;
  const travel = Math.hypot(to.x - from.x, to.z - from.z) > 0.05;
  autoRef.position.x = from.x + (to.x - from.x) * e;
  autoRef.position.z = from.z + (to.z - from.z) * e;
  autoRef.yaw = fromYaw + (toYaw - fromYaw) * e;
  if (!plan.landOnDone) {
    autoRef.position.y = from.y + (to.y - from.y) * e;
  } else if (!travel) {
    autoRef.position.y = from.y + (to.y - 0.3 - from.y) * e;
  } else {
    // 水平到了才開始降（擋住了也最多等 AUTO_SETTLE_MS）
    if (plan.descendAt === undefined && t >= 1) {
      const dx = droneState.position.x - to.x;
      const dz = droneState.position.z - to.z;
      if (dx * dx + dz * dz < 0.25 * 0.25 || plan.elapsed - plan.duration > AUTO_SETTLE_MS) plan.descendAt = plan.elapsed;
    }
    // 停在地上（降落在別處）也要先升到 1 m 才飛回去
    const cruise = Math.max(from.y, HOME_POSITION.y + 1);
    if (plan.descendAt === undefined) autoRef.position.y = from.y + (cruise - from.y) * e;
    else {
      const span = Math.max(1000, (cruise - to.y) * 700);
      const d = Math.min((plan.elapsed - plan.descendAt) / span, 1);
      autoRef.position.y = cruise + (to.y - 0.3 - cruise) * easeInOut(d);
    }
  }
  RealFlight.track(autoRef, tune);
  integrateReal(tune);
  if (t < 1) return;
  const waited = plan.elapsed - (plan.descendAt ?? plan.duration);
  const overtime = waited > AUTO_SETTLE_MS + Math.max(1000, (Math.max(from.y, HOME_POSITION.y + 1) - to.y) * 700);
  const done = plan.landOnDone ? droneState.isGrounded && (!travel || plan.descendAt !== undefined) : RealFlight.settled(autoRef);
  if (done || overtime) {
    if (plan.landOnDone && !droneState.isGrounded) {
      // 擋住了降不下來：原地放下，不要卡在回家狀態
      droneState.position.y = HOME_POSITION.y;
      droneState.velocity.x = droneState.velocity.y = droneState.velocity.z = 0;
    }
    if (!plan.landOnDone) droneState.yaw = plan.toYaw;
    finishAutopilot(plan);
  }
}
