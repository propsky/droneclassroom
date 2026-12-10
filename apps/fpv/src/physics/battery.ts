import { maxThrustN, type DroneSpec } from '../config/drone';

/**
 * CREAFLY：擬真電池（可關，預設關：原作是無限電量、電壓不變）。
 * 鋰聚電池的靜置電壓隨剩餘電量下降，大電流時再被內阻往下拉（壓降，sag）；電壓低，馬達轉速跟著低，
 * 推力 ∝ 轉速² ∝ 電壓²。所以同樣的油門，滿電猛、快沒電軟，猛推油門時更明顯。
 * 只在自己飛時有（示範一律滿電、不壓降，跟風一樣）。數字都是 5 吋花式機的典型值 [GUESS]。
 */
export interface BatterySpec {
  cells: number; // 串數（S）
  capacityMah: number;
}

export interface BatteryState {
  usedMah: number;
  volts: number; // 整顆電池，目前負載下
  amps: number;
}

export const BATTERY_CELLS = [4, 6] as const;
export const BATTERY_CAPACITIES = [850, 1100, 1300, 1500, 1800] as const;
export const DEFAULT_BATTERY: BatterySpec = { cells: 6, capacityMah: 1300 };

/** 給畫面看的：加上串數與剩餘電量。 */
export interface BatteryReading extends BatteryState {
  cells: number;
  soc: number; // 0–1
}

export const batteryReading = (b: BatteryState, spec: BatterySpec): BatteryReading => ({ ...b, cells: spec.cells, soc: stateOfCharge(b, spec) });

export const LOW_CELL_V = 3.5; // 負載下每顆低於這個：OSD 警告（Betaflight 預設 vbat_warning_cell 3.5 V）
export const LAND_SOC = 0.2; // 剩不到兩成（靜置每顆約 3.73 V）：該降落了，再飛會傷電池

/** 鋰聚電芯靜置電壓對剩餘電量（每 5%，0% → 100%），常見放電曲線。 */
const REST_CURVE = [3.27, 3.61, 3.69, 3.71, 3.73, 3.75, 3.77, 3.79, 3.80, 3.82, 3.84, 3.85, 3.87, 3.91, 3.95, 3.98, 4.02, 4.08, 4.11, 4.15, 4.20];

const DEFAULT_MAX_THRUST = 4 * 1.5 * 9.81; // 預設 5 吋機
const FULL_POWER_W = 2900; // 預設機全油門的電功率（6S 約 130 A）
const POWER_EXP = 1.07; // 功率對推力：懸停約 12 A、全油門約 130 A
const CELL_OHM_AT_1300 = 0.003; // 每顆內阻，容量越大越小
const REF_CELL_V = 4.15; // 滿電輕負載：這時推力就是原作的推力

/** 每顆的靜置電壓，`soc` 0–1。 */
export function restCellVolts(soc: number): number {
  const x = Math.min(1, Math.max(0, soc)) * (REST_CURVE.length - 1);
  const i = Math.min(Math.floor(x), REST_CURVE.length - 2);
  return REST_CURVE[i]! + (x - i) * (REST_CURVE[i + 1]! - REST_CURVE[i]!);
}

export const stateOfCharge = (b: BatteryState, spec: BatterySpec): number => Math.max(0, 1 - b.usedMah / spec.capacityMah);

export const fullBattery = (spec: BatterySpec): BatteryState => ({ usedMah: 0, volts: spec.cells * restCellVolts(1), amps: 0 });

/** 推力倍率（≤ 1）：目前負載下的電壓對「滿電輕負載」的平方。 */
export function thrustFactor(b: BatteryState, spec: BatterySpec): number {
  const r = b.volts / (spec.cells * REF_CELL_V);
  return Math.min(1, r * r);
}

/** 推出 `thrustN` 要的電功率（W）。 */
export function powerW(thrustN: number, drone: DroneSpec): number {
  const max = maxThrustN(drone);
  return FULL_POWER_W * (max / DEFAULT_MAX_THRUST) * Math.max(0, thrustN / max) ** POWER_EXP;
}

/** 一步放電：電功率 P = V·I，V = 靜置電壓 − I·內阻，解出這一步的電壓與電流，累計用掉的 mAh。純函式。 */
export function batteryStep(b: BatteryState, spec: BatterySpec, thrustN: number, drone: DroneSpec, dt: number): BatteryState {
  const rest = spec.cells * restCellVolts(stateOfCharge(b, spec));
  const ohm = spec.cells * CELL_OHM_AT_1300 * (1300 / spec.capacityMah);
  const p = powerW(thrustN, drone);
  const disc = rest * rest - 4 * ohm * p;
  const volts = disc > 0 ? (rest + Math.sqrt(disc)) / 2 : rest / 2; // 要太多功率：電壓垮到一半（電池給不出來）
  const amps = volts > 0 ? p / volts : 0;
  return { usedMah: b.usedMah + (amps * dt * 1000) / 3600, volts, amps };
}
