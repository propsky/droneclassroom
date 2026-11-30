// 關卡 JSON schema 型別 — 與 legacy levels/chapter{1,2,3}.json 完全相容。
// 座標系慣例：右手系、機頭朝 -Z、yaw 正向 = 左轉（與 legacy Three.js 版一致）。
import type { RealFlightOptions, WindDef } from './realFlightOptions';

/**
 * 物件物理屬性（選填）。
 * 教育模擬器目前主要用 collidable；其餘欄位預留 Havok / 實體賽道化。
 */
export interface SimPhysicsDef {
  /** 是否參與碰撞（障礙預設跟 solid；圈/氣球預設 false） */
  collidable?: boolean;
  /** 質量 kg；未設 = 靜態/運動學體 */
  massKg?: number;
  /** 恢復係數 0–1 */
  restitution?: number;
  /** 摩擦係數 0–1 */
  friction?: number;
  /** 受重力影響 */
  gravity?: boolean;
}

export interface RingDef {
  x: number;
  y: number;
  z: number;
  color?: number | string;
  label?: string;
  /** 圈直徑（公尺）；缺省 3（與模擬器 torus 預設一致） */
  diameter?: number;
  /** 圈管粗細（公尺，僅視覺）；缺省 0.24 */
  thickness?: number;
  /** 每 tick 自轉角速度；缺省 0.015 */
  spin?: number;
  /**
   * 擺放角度（度）。和機頭 yaw 同一套：0 = 圈面朝前後，機頭朝 -Z 正好穿過；
   * 正值往左轉。有自轉時這是起始角度。穿過判定要從圈面中間穿過（RingPassJudge），所以角度會影響判定。
   */
  yaw?: number;
  /** 上下漂浮幅度 m；0 = 關閉；缺省 0.2 */
  bobAmp?: number;
  /** 旋轉鑽圈關：機頭需對準的 yaw 角（度）才算穿過 */
  faceYaw?: number;
  /** faceYaw 容差（度），預設 35 */
  faceTol?: number;
  physics?: SimPhysicsDef;
}

export interface ObstacleDef {
  type: 'cube' | 'soft-cube';
  /** true = 實心，AABB 阻擋 */
  solid?: boolean;
  x: number;
  y: number;
  z: number;
  size: number;
  color?: number | string;
  physics?: SimPhysicsDef;
}

export interface BalloonDef {
  x: number;
  y: number;
  z: number;
  color?: number | string;
  label?: string;
  /** 球徑 m（預設 1.4）；戳破判定中心距 = diameter/2 + 機身觸及 0.7 */
  diameter?: number;
  physics?: SimPhysicsDef;
}

interface PassZoneBase {
  x: number;
  z: number;
  label: string;
  /** 地面標記圈直徑（position 型，預設 1.8） */
  markerDiameter?: number;
  /** 觸發體水平半徑（heading/altitude）；未設定 = 不限水平位置 */
  triggerRadius?: number;
  /** 要連續待在裡面這麼多秒才算（懸停、停住）；未設定 = 碰到就算 */
  holdSec?: number;
  /** 待在裡面時速度不能超過這個（m/s），用來要求「停住」；未設定 = 不限 */
  maxSpeed?: number;
}

export interface AltitudeZone extends PassZoneBase {
  type: 'altitude';
  minY?: number;
  maxY?: number;
}

export interface PositionZone extends PassZoneBase {
  type: 'position';
  minX?: number;
  maxX?: number;
  minZ?: number;
  maxZ?: number;
  minY?: number;
  maxY?: number;
}

/**
 * accumulated：從本關開始的有號累積轉角（不折 360，多轉一圈不算）。
 * facing：機頭朝向（折回 360° 的最短角差），給「面對某方向」用。
 */
/** 穿圈順序：sequential＝照陣列順序。 */
export type RingOrder = 'sequential';

export type HeadingYawMode = 'accumulated' | 'facing';

export interface HeadingZone extends PassZoneBase {
  type: 'heading';
  /**
   * 目標角（度）。
   * yawMode=accumulated 時是累積轉角，例如左轉一整圈要寫 360，不是 0。
   * yawMode=facing 時是機頭朝向。
   */
  targetYaw: number;
  /** 容差（度）。省略時用 HEADING_TOLERANCE_DEG；舊關卡（沒寫 yawMode）沿用當時的 20° */
  tolerance: number;
  /**
   * 判定方式。新關卡一律寫明（官方關卡、關卡編輯器、範本）。
   * 沒寫的是舊關卡，當時比的是機頭朝向，所以視為 facing（見 HeadingJudge.modeOf）。
   */
  yawMode?: HeadingYawMode;
}

export type PassZoneDef = AltitudeZone | PositionZone | HeadingZone;

export interface OrbitDef {
  center?: [number, number, number];
  radius?: number;
  height?: number;
}

/**
 * 俯視相機覆寫（選配）— 預設由 guide 折線 bounding box 自動取景；
 * 關卡想固定鏡位時（例如自由畫布無 guide）可用此欄位指定。
 */
export interface TopdownCamDef {
  x: number;
  y: number;
  z: number;
  lookAt: [number, number, number];
}

/** 飛行範圍（地面 X/Z 的框）。 */
export interface FlightBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface LevelDef {
  /** "章-關"，如 "1-0" */
  id: string;
  name: string;
  intro?: string;
  hud?: string;
  /** 僅 1-0：時間到自動進下一關（秒） */
  duration?: number;
  /** 自由活動：無過關順序 */
  freeplay?: boolean;
  /** 要求返航起飛墊並降落才算過關 */
  returnHome?: boolean;
  /** 畫畫教室：啟用畫筆 */
  draw?: boolean;
  drawHeight?: number;
  view?: 'topdown' | 'orbit3d';
  orbit?: OrbitDef;
  /** 俯視相機覆寫（選配，向後相容：缺省時由 guide bounds 自動取景） */
  topdownCam?: TopdownCamDef;
  /** 場景環境：展場模式用不同天空 / 霧效（F-02） */
  sceneEnv?: 'default' | 'exhibition';
  /**
   * 場地地板圖。只存本機相對路徑 `/api/levels/{id}/floor`（可帶 ?v=），
   * 圖片本體在伺服器，不放進 JSON。
   */
  floorImage?: string;
  /** 場地底圖長邊的實際長度（公尺，10～60）。沒寫＝30m；照片比例一律保留。 */
  floorSize?: number;
  /** 照片中心在地面上的位置（公尺）。沒寫＝置中在起飛墊。只影響畫面，不影響判定。 */
  floorOffset?: { x: number; z: number };
  /** 飛行範圍：無人機飛不出這個框（地面 X/Z，公尺）。沒寫＝不限。判定見 FlightArea。 */
  flightBounds?: FlightBounds;
  /** 目標圖形參考線（俯視 [x,z] 折線） */
  guide?: [number, number][];
  penColors?: string[];
  rings?: RingDef[];
  /** 'sequential'＝要照陣列順序穿圈。沒寫＝任意順序都算（老師自建的舊關卡照舊）。 */
  ringOrder?: RingOrder;
  obstacles?: ObstacleDef[];
  balloons?: BalloonDef[];
  passZones?: PassZoneDef[];
  /** 'real'＝這關一定用真實物理（教力與運動用），學生不能切回簡易 */
  physics?: 'real';
  /** 真實物理的細項：關卡強制的項目，學生改不了（見 RealFlightOptions） */
  realOptions?: Partial<RealFlightOptions>;
  /** 這關的風（只在真實物理生效；細項「風：依關卡」時才吹） */
  wind?: WindDef;
}

export interface ChapterDef {
  chapter: number;
  name: string;
  description?: string;
  levels: LevelDef[];
}

/** 寬鬆執行期驗證：確保載入的 JSON 至少長得像章節資料 */
export function isChapterDef(v: unknown): v is ChapterDef {
  if (typeof v !== 'object' || v === null) return false;
  const c = v as Record<string, unknown>;
  return typeof c.chapter === 'number' && Array.isArray(c.levels);
}
