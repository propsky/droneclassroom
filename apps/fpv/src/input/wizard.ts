import { t } from '../i18n/i18n';
import { displayName } from './device-model';
import { DEFAULT_STICK_MODE, stickOf, type StickFunction, type StickMode } from './stick-mode';

const STICK_FUNCTIONS: readonly StickFunction[] = ['throttle', 'yaw', 'pitch', 'roll'];
import { PROFILE_VERSION, validateProfile, type ArmBinding, type Profile } from './profile';
import { STICK_CHANNELS, type RawSample, type StickChannel } from './types';
import { ArmDetector, PushDetector, StillnessDetector, type PushStatus } from './wizard-detect';

export const WIZARD_STEPS = ['range', 'center', 'throttle', 'yaw', 'pitch', 'roll', 'arm', 'pause', 'reset', 'confirm'] as const;
/** Steps that may be skipped with "Next": radio controls for arm (then Space arms), pause and reset. */
const OPTIONAL: readonly WizardStep[] = ['arm', 'pause', 'reset'];
export type WizardStep = (typeof WIZARD_STEPS)[number];
export const FULL_TRAVEL = 1.0; // raw units (of 2.0) counted as "moved through full travel"
const NEEDED_AXES = 4;

/** The prompt for a step; the stick of a stick step comes from the pilot's stick mode. */
export const stepPrompt = (step: WizardStep, mode: StickMode = DEFAULT_STICK_MODE): string => {
  const fn = STICK_FUNCTIONS.find((f) => f === step);
  return t(`wizard.prompt.${step}` as const, fn ? { stick: t(stickOf(mode, fn) === 'left' ? 'stick.left' : 'stick.right') } : undefined);
};

export interface WizardView {
  step: WizardStep;
  stepNumber: number; // 1-based
  canAdvance: boolean;
  status: string;
  travel: number[]; // max - min per axis
  assigned: Partial<Record<StickChannel, { index: number; inverted: boolean }>>;
  arm: ArmBinding | null;
  pause: ArmBinding | null;
  reset: ArmBinding | null;
}

function describePush(s: PushStatus): string {
  switch (s.kind) {
    case 'idle': return t('wizard.push.idle');
    case 'holding': return t('wizard.push.holding', { index: s.index });
    case 'ambiguous': return t('wizard.push.ambiguous', { axes: s.others.join(', ') });
    case 'taken': return t('wizard.push.taken', { index: s.index, owner: s.owner });
    case 'release': return t('wizard.push.release', { index: s.index, inv: s.inverted ? t('wizard.inverted') : '' });
    case 'done': return t('wizard.push.done', { index: s.index, inv: s.inverted ? t('wizard.inverted') : '' });
  }
}

/** Step-by-step calibration. Pure: feed samples with a timestamp, advance with next(). */
export class CalibrationWizard {
  private stepIndex = 0;
  private min: number[] = [];
  private max: number[] = [];
  private rest: number[] | null = null;
  private assigned: WizardView['assigned'] = {};
  private arm: ArmBinding | null = null;
  private extra: { pause: ArmBinding | null; reset: ArmBinding | null } = { pause: null, reset: null };
  private still = new StillnessDetector();
  private push: PushDetector | null = null;
  private armDetector: ArmDetector | null = null;
  private ready = false;
  private status = t('wizard.waiting');
  private deadzone = 0;

  constructor(readonly deviceId: string) {}

  /**
   * Starts at the confirm step with another device's calibration (same model): the pilot checks the
   * live values, then saves it for `deviceId` or cancels and calibrates from the start.
   */
  static reviewing(deviceId: string, borrowed: Profile): CalibrationWizard {
    const w = new CalibrationWizard(deviceId);
    w.min = borrowed.axisRanges.map((r) => r.min);
    w.max = borrowed.axisRanges.map((r) => r.max);
    w.rest = borrowed.axisRanges.map((r) => r.center);
    w.assigned = Object.fromEntries(STICK_CHANNELS.map((n) => [n, { index: borrowed.channels[n].index, inverted: borrowed.channels[n].inverted }]));
    w.arm = borrowed.arm ?? null;
    w.extra = { pause: borrowed.pause ?? null, reset: borrowed.reset ?? null };
    w.deadzone = borrowed.deadzone;
    w.stepIndex = WIZARD_STEPS.indexOf('confirm');
    w.ready = true;
    w.status = t('wizard.borrowed', { from: displayName(borrowed.deviceId) });
    return w;
  }

  get step(): WizardStep {
    return WIZARD_STEPS[this.stepIndex]!;
  }

  feed(sample: RawSample, now: number): void {
    const axes = sample.axes;
    if (this.min.length !== axes.length) {
      this.min = [...axes];
      this.max = [...axes];
    }
    axes.forEach((v, i) => {
      this.min[i] = Math.min(this.min[i]!, v);
      this.max[i] = Math.max(this.max[i]!, v);
    });
    const step = this.step;
    if (step === 'range') {
      const moved = this.travel().filter((t) => t >= FULL_TRAVEL).length;
      this.ready = moved >= NEEDED_AXES;
      this.status = t('wizard.range', { moved, needed: NEEDED_AXES });
    } else if (step === 'center') {
      if (this.ready) return;
      if (this.still.feed(axes, now)) {
        this.rest = [...axes];
        this.ready = true;
        this.status = t('wizard.centerDone');
      } else this.status = t('wizard.centerWait');
    } else if (this.push) {
      const result = this.push.feed(axes, this.min, this.max, now);
      this.status = describePush(result);
      if (result.kind === 'done') {
        this.assigned[step as StickChannel] = { index: result.index, inverted: result.inverted };
        this.ready = true;
      }
    } else if (this.armDetector && (step === 'pause' || step === 'reset')) {
      if (this.extra[step]) return;
      const found = this.armDetector.feed(sample, now);
      this.extra[step] = found;
      this.status = found
        ? t('wizard.bindBound', { kind: found.kind === 'button' ? 'button' : 'axis', index: found.index })
        : this.armDetector.sawOn ? t('wizard.armSawOn') : t('wizard.bindWait');
    } else if (this.armDetector && !this.arm) {
      this.arm = this.armDetector.feed(sample, now);
      this.status = this.arm
        ? t('wizard.armBound', { kind: this.arm.kind === 'button' ? 'button' : 'axis', index: this.arm.index })
        : this.armDetector.sawOn ? t('wizard.armSawOn') : t('wizard.armWait');
    }
  }

  next(): void {
    if (!this.ready || this.step === 'confirm') return;
    this.stepIndex += 1;
    this.enter();
  }

  /** Restart the current step (e.g. after an ambiguous push). */
  redo(): void {
    const step = this.step;
    if (step === 'center') this.rest = null;
    if ((STICK_CHANNELS as readonly string[]).includes(step)) delete this.assigned[step as StickChannel];
    if (step === 'arm') this.arm = null;
    if (step === 'pause' || step === 'reset') this.extra[step] = null;
    this.enter();
  }

  view(): WizardView {
    return {
      step: this.step,
      stepNumber: this.stepIndex + 1,
      canAdvance: this.ready,
      status: this.status,
      travel: this.travel(),
      assigned: { ...this.assigned },
      arm: this.arm,
      pause: this.extra.pause,
      reset: this.extra.reset,
    };
  }

  /** The finished profile; throws when calibration is incomplete or inconsistent. */
  profile(): Profile {
    const rest = this.rest;
    if (!rest || this.step !== 'confirm') throw new Error(t('wizard.notDone'));
    const ranges = rest.map((center, i) => ({ min: this.min[i]!, center, max: this.max[i]! }));
    const channel = (name: StickChannel) => {
      const a = this.assigned[name];
      if (!a) throw new Error(t('wizard.unassigned', { name }));
      return { index: a.index, ...ranges[a.index]!, inverted: a.inverted };
    };
    const result = validateProfile({
      version: PROFILE_VERSION,
      deviceId: this.deviceId,
      axisRanges: ranges,
      channels: Object.fromEntries(STICK_CHANNELS.map((n) => [n, channel(n)])),
      ...(this.arm ? { arm: this.arm } : {}),
      ...(this.extra.pause ? { pause: this.extra.pause } : {}),
      ...(this.extra.reset ? { reset: this.extra.reset } : {}),
      deadzone: this.deadzone,
    });
    if (typeof result === 'string') throw new Error(t('wizard.invalid', { reason: result }));
    return result;
  }

  private travel(): number[] {
    return this.min.map((lo, i) => this.max[i]! - lo);
  }

  private enter(): void {
    const step = this.step;
    this.ready = step === 'confirm' || OPTIONAL.includes(step);
    this.status = step === 'confirm' ? t('wizard.confirmStatus') : step === 'arm' ? t('wizard.armWait') : OPTIONAL.includes(step) ? t('wizard.bindWait') : t('wizard.waiting');
    this.still = new StillnessDetector();
    this.push = null;
    this.armDetector = null;
    if ((STICK_CHANNELS as readonly string[]).includes(step) && this.rest) {
      const owners = new Map(Object.entries(this.assigned).map(([name, a]) => [a.index, name]));
      this.push = new PushDetector(this.rest, owners);
    } else if (step === 'arm' || OPTIONAL.includes(step)) {
      // Never offer an input that is already a stick, the arm switch or the pause control.
      const taken = [this.arm, step === 'reset' ? this.extra.pause : null].filter((b): b is ArmBinding => b !== null);
      const axes = [...Object.values(this.assigned).map((a) => a.index), ...taken.filter((b) => b.kind === 'axis').map((b) => b.index)];
      this.armDetector = new ArmDetector(axes, taken.filter((b) => b.kind === 'button').map((b) => b.index));
    }
  }
}
