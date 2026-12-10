/**
 * Which hand flies which function. Only where the sticks are drawn and how hints name them depend on
 * it: the radio sends channels by function (roll, pitch, throttle, yaw) whatever the mode, and the
 * calibration finds them by asking for each function, so input, rates and curves are unaffected.
 */
export type StickMode = 1 | 2 | 3;
export type StickFunction = 'throttle' | 'yaw' | 'pitch' | 'roll';
export type StickSide = 'left' | 'right';

export const STICK_MODES: readonly StickMode[] = [1, 2, 3];
export const DEFAULT_STICK_MODE: StickMode = 2;

/** Vertical and horizontal function of each stick. Mode 1 (Japan), Mode 2 (US), Mode 3 (China) [INFERRED from common usage]. */
export const STICK_LAYOUT: Record<StickMode, Record<StickSide, { vertical: StickFunction; horizontal: StickFunction }>> = {
  1: { left: { vertical: 'pitch', horizontal: 'yaw' }, right: { vertical: 'throttle', horizontal: 'roll' } },
  2: { left: { vertical: 'throttle', horizontal: 'yaw' }, right: { vertical: 'pitch', horizontal: 'roll' } },
  3: { left: { vertical: 'pitch', horizontal: 'roll' }, right: { vertical: 'throttle', horizontal: 'yaw' } },
};

/** The stick that carries `fn` in `mode`. */
export function stickOf(mode: StickMode, fn: StickFunction): StickSide {
  const l = STICK_LAYOUT[mode].left;
  return l.vertical === fn || l.horizontal === fn ? 'left' : 'right';
}

export const parseStickMode = (v: string | null | undefined): StickMode | null => STICK_MODES.find((m) => String(m) === v) ?? null;
