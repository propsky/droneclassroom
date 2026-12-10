import { t } from '../i18n/i18n';
import type { DeviceInfo, InputSource, RawSample } from './types';

/** The subset of the browser Gamepad we rely on; lets tests feed recorded data. */
export interface GamepadLike {
  id: string;
  index: number;
  connected: boolean;
  timestamp: number;
  axes: readonly number[];
  buttons: readonly { pressed: boolean }[];
}

export type PadReader = () => readonly (GamepadLike | null)[];

export const browserPads: PadReader = () => {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) {
    throw new Error(t('input.noGamepadApi'));
  }
  return navigator.getGamepads();
};

/**
 * Reads the Gamepad API. Chrome/Edge expose a device only after an input changes,
 * so an empty list right after connecting is normal; the UI asks the user to move a stick.
 * When two pads report the same id, the first one wins.
 */
export class GamepadInputSource implements InputSource {
  private selected: string | null = null;

  constructor(private readonly readPads: PadReader = browserPads) {}

  private pads(): GamepadLike[] {
    return this.readPads().filter((p): p is GamepadLike => p !== null && p.connected);
  }

  listDevices(): DeviceInfo[] {
    return this.pads().map((p) => ({
      id: p.id,
      name: p.id,
      axes: p.axes.length,
      buttons: p.buttons.length,
    }));
  }

  select(deviceId: string | null): void {
    this.selected = deviceId;
  }

  selectedId(): string | null {
    return this.selected;
  }

  poll(): RawSample | null {
    if (this.selected === null) return null;
    const pad = this.pads().find((p) => p.id === this.selected);
    if (!pad) return null;
    return {
      t: pad.timestamp,
      deviceId: pad.id,
      axes: [...pad.axes],
      buttons: pad.buttons.map((b) => b.pressed),
    };
  }
}
