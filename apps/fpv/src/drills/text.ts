import { t, tOr } from '../i18n/i18n';
import type { Check, DrillSide } from './types';

/** Display name of a drill (skill.<id>.name). */
export const drillName = (id: string): string => tOr(`skill.${id}.name`, id);
export const sideName = (side: DrillSide): string => t(`drill.side.${side}`);

/** "Drift 0.42 m (< 1 m) ✓". */
export const checkText = (c: Check): string => c.binary
  ? `${tOr(`drill.check.${c.id}`, c.id)} ${c.ok ? '✓' : '✗'}`
  : `${tOr(`drill.check.${c.id}`, c.id)} ${Number.isInteger(c.value) ? c.value : c.value.toFixed(2)}${c.unit.startsWith('/') ? '' : ' '}${c.unit}（${c.target}）${c.ok ? '✓' : '✗'}`;
