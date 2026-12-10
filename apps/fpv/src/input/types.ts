export interface ControlFrame {
  t: number; // ms
  roll: number; // -1..1, + = stick right
  pitch: number; // -1..1, + = stick up (forward)
  yaw: number; // -1..1, + = stick right
  throttle: number; // 0..1
  arm: boolean;
  mode: 'acro' | 'angle' | 'horizon' | 'dji-p' | 'dji-s' | 'dji-a'; // flight mode in effect for this frame (recorded, so replay matches)
  turtle?: boolean; // CREAFLY：翻龜開關（只在墜毀後的殘骸上有作用，見 physics/wreck.ts）
}

export interface DeviceInfo {
  id: string; // stable across reloads (Gamepad.id); used as the profile key
  name: string;
  axes: number;
  buttons: number;
}

export interface RawSample {
  t: number; // ms, device timestamp; unchanged t means no new data
  deviceId: string;
  axes: number[]; // as delivered by the device, usually -1..1
  buttons: boolean[];
}

export interface InputSource {
  listDevices(): DeviceInfo[];
  /** Latest sample of the selected device, or null when it is not present. */
  poll(): RawSample | null;
  /** Chooses which listed device poll() reads; null clears the choice. */
  select(deviceId: string | null): void;
}

export type StickChannel = 'throttle' | 'yaw' | 'pitch' | 'roll';
export const STICK_CHANNELS: readonly StickChannel[] = ['throttle', 'yaw', 'pitch', 'roll'];
