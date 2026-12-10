import { t, tOr, type Key } from '../i18n/i18n';
import type { ManeuverDef, MistakeDef, PhaseDef } from './types';

/**
 * Display text for a maneuver: the translation under maneuver.<id>.*, else the data's own text,
 * else (empty data text: a generated trick) the shared template under trick.*, filled with the
 * maneuver's axis, direction and angle. New tricks therefore need no texts of their own.
 */
const AXIS_NAME = { pitch: 'Pitch', roll: 'Roll', yaw: 'Yaw' } as const;
const vars = (m: ManeuverDef) => ({ axis: AXIS_NAME[m.axis], dir: t(`trick.dir.${m.axis}.${m.direction > 0 ? 'pos' : 'neg'}` as Key), deg: m.rotationDeg });
const own = (key: string, text: string, template: () => string) => tOr(key, text || template());

type PhaseField = 'name' | 'goal' | 'throttle' | 'stick';

/** Template key for a phase text: the throttle hint depends on whether the trick punches and holds hover. */
function phaseKey(m: ManeuverDef, p: PhaseDef, field: PhaseField): Key {
  if (field === 'throttle' && p.id === 'entry') return m.demo.punchMs > 0 ? 'trick.entry.throttlePunch' : 'trick.entry.throttleHover';
  if (field === 'throttle' && p.id === 'rotate') return m.demo.holdHover ? 'trick.rotate.throttleHover' : 'trick.rotate.throttleLow';
  if (field === 'throttle' && p.id === 'recover' && m.demo.holdHover) return 'trick.rotate.throttleHover'; // a yaw turn never falls: keep hover
  return `trick.${p.id}.${field}` as Key;
}

export const maneuverName = (m: ManeuverDef): string => tOr(`maneuver.${m.id}.name`, m.name);
export const maneuverDescription = (m: ManeuverDef): string => own(`maneuver.${m.id}.description`, m.description, () => t('trick.description', vars(m)));
export const phaseText = (m: ManeuverDef, p: PhaseDef, field: PhaseField): string =>
  own(`maneuver.${m.id}.${p.id}.${field}`, p[field], () => t(phaseKey(m, p, field), vars(m)));
export const mistakeName = (m: ManeuverDef, x: MistakeDef): string => own(`maneuver.${m.id}.mistake.${x.id}.name`, x.name, () => tOr(`trick.mistake.${x.id}.name`, x.id));
export const mistakeHint = (m: ManeuverDef, x: MistakeDef): string => own(`maneuver.${m.id}.mistake.${x.id}.hint`, x.hint, () => tOr(`trick.mistake.${x.id}.hint`, x.id));
