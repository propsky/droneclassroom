import { t, tOr } from '../i18n/i18n';
import { analyzeAltitudeLoss, withNotableLoss } from '../analysis/altitude-loss';
import { computeMetrics, DEFAULT_RECOVERY } from '../analysis/metrics';
import { collisionRadiusM } from '../config/drone';
import type { FcSettings } from '../fc/command';
import { ceilingAt } from '../physics/arena';
import { durationMs } from '../record/recording';
import { skillById } from '../skills/catalog';
import type { SkillResult } from '../skills/types';
import type { Attempt, AttemptInput, TrainingMode } from './attempt-types';

export type { Attempt, AttemptInput, AttemptSkill, TrainingMode } from './attempt-types';

export const modeLabel = (m: TrainingMode): string => t(`mode.${m}` as const);
export const HISTORY_LIMIT = 20;
const flagText = (f: string) => tOr(`flag.${f}`, f);

/** "✓", or "✗ (late release)"; unfinished runs say so. */
function verdict(r: SkillResult): string {
  if (!r.done) return t('status.incomplete');
  return r.success ? '✓' : `✗${r.flags.length ? ` (${r.flags.map(flagText).join(', ')})` : ''}`;
}

/** Keeps the last attempts (newest last, at most HISTORY_LIMIT) and judges each with its skill. */
export class AttemptLog {
  private list: Attempt[] = [];
  private nextId = 1;
  /** Flight settings for attempts that do not bring their own (imports). The session keeps it current. */
  fc: FcSettings | null = null;

  get all(): readonly Attempt[] {
    return this.list;
  }

  get last(): Attempt | null {
    return this.list[this.list.length - 1] ?? null;
  }

  /** Forgets every attempt; numbering continues, so a new #id never repeats an old one. */
  clear(): void {
    this.list = [];
  }

  add(a: AttemptInput, imported = false): Attempt {
    const samples = a.recording.samples;
    const skill = skillById(a.skill?.id);
    const fc = a.fc ?? this.fc;
    const result = skill && a.skill && fc
      ? skill.configure({ drone: a.drone, arena: a.arena, fc, side: a.skill.side, startAltitude: a.skill.startAltitude, punchThrottle: a.skill.punchThrottle }).judge(samples)
      : null;
    const metrics = computeMetrics(samples, {
      startRateDps: 100, doneDeg: 350, radius: collisionRadiusM(a.drone), ceilingAt: (x, z) => ceilingAt(a.arena, x, z), recovery: DEFAULT_RECOVERY,
    });
    const window = samples.filter((s) => s.t >= (metrics.rotationStartT ?? -Infinity) && s.t <= (metrics.recoveredT ?? Infinity));
    const loss = withNotableLoss(analyzeAltitudeLoss(window.length > 1 ? window : samples, a.drone), metrics.maxLoss);
    const id = this.nextId++;
    const mistake = skill?.mistakes().find((m) => m.id === a.mistake);
    const side = skill && skill.sides && skill.sides.length > 1 && a.skill ? `（${tOr(`drill.side.${a.skill.side}`, a.skill.side)}）` : '';
    const what = (imported ? `${t('history.imported')} ` : '')
      + (skill ? `${skill.name()}${side}${a.mode ? `・${modeLabel(a.mode)}` : ''}${mistake ? `・✗ ${mistake.name}` : ''}` : t('phase.free'));
    const tail = result ? verdict(result) : `${(durationMs(a.recording) / 1000).toFixed(0)} s`;
    const attempt: Attempt = { ...a, id, label: `#${id} ${what} ${tail}`, result, metrics, loss, imported };
    this.list = [...this.list, attempt].slice(-HISTORY_LIMIT);
    return attempt;
  }
}
