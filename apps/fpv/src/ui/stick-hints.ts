import { t } from '../i18n/i18n';
import { stickOf, type StickMode } from '../input/stick-mode';
import type { PhaseGuideItem } from '../skills/types';

/**
 * A phase's hints on the pilot's two sticks: the throttle hint on the throttle stick, the axis hint on
 * the stick that carries the maneuver's axis (both on one stick when they share it, e.g. yaw in Mode 2),
 * and "centred" on a stick with nothing to do.
 */
export function stickHints(mode: StickMode, p: Pick<PhaseGuideItem, 'throttle' | 'stick' | 'axis'>): { left: string; right: string } {
  const throttleOn = stickOf(mode, 'throttle');
  const axisOn = stickOf(mode, p.axis);
  const on = (side: 'left' | 'right') => [side === throttleOn ? p.throttle : null, side === axisOn ? p.stick : null].filter((x): x is string => x !== null);
  const text = (side: 'left' | 'right') => (on(side).length ? on(side).join(t('phase.join')) : t('phase.centred'));
  return { left: text('left'), right: text('right') };
}
