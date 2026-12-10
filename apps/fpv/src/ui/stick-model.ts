import type { ControlFrame } from '../input/types';
import { DEFAULT_STICK_MODE, STICK_LAYOUT, type StickMode, type StickSide } from '../input/stick-mode';

export interface StickPoint {
  left: number; // % from the left edge of the stick box
  top: number; // % from the top edge of the stick box
}

const fromAxis = (value: number): number => (value + 1) * 50;

/** Where each stick sits for `frame`, by the stick mode (throttle 0…1 runs bottom to top; the rest are centred). */
export function stickPoints(frame: ControlFrame, mode: StickMode = DEFAULT_STICK_MODE): { left: StickPoint; right: StickPoint } {
  const point = (side: StickSide): StickPoint => {
    const { vertical, horizontal } = STICK_LAYOUT[mode][side];
    return { left: fromAxis(frame[horizontal]), top: vertical === 'throttle' ? (1 - frame.throttle) * 100 : 100 - fromAxis(frame[vertical]) };
  };
  return { left: point('left'), right: point('right') };
}

export const percent = (value: number): string => `${Math.round(value * 100)}%`;
