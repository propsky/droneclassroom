import type { PilotAxes } from '../fc/rates';
import type { ControlFrame } from '../input/types';
import type { Vec3 } from '../math/vec3';
import type { DroneState } from '../physics/state';
import type { BatteryReading } from '../physics/battery';

/** The one record every panel reads; live view and replay share it (spec: 同步資料模型). */
export interface FlightSample {
  t: number; // simulation time, ms
  input: ControlFrame;
  rateTarget: Vec3; // deg/s, body frame
  state: DroneState;
  thrust: number; // N
  /**
   * Body-axis rotation integrated every physics step since the last reset, deg, pilot sign
   * (backflip = negative pitch). Not Euler angles, so it never jumps during a flip.
   */
  rotation: PilotAxes;
  phase: string;
  battery?: BatteryReading; // CREAFLY：擬真電池開著時
}
