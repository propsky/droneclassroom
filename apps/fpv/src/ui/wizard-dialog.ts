import { t } from '../i18n/i18n';
import type { InputController, InputSnapshot } from '../input/input-controller';
import { STICK_CHANNELS } from '../input/types';
import type { StickMode } from '../input/stick-mode';
import { FULL_TRAVEL, stepPrompt, WIZARD_STEPS, type WizardStep } from '../input/wizard';
import { armText } from './controller-panel';
import { byId, guarded, h, setText } from './dom';

const STEP_LABEL: Record<WizardStep, string> = {
  range: t('wiz.step.range'), center: t('wiz.step.center'), throttle: t('axis.throttle'), yaw: t('axis.yaw'), pitch: t('axis.pitch'), roll: t('axis.roll'), arm: t('axis.arm'),
  pause: t('wiz.step.pause'), reset: t('wiz.step.reset'), confirm: t('wiz.step.confirm'),
};

/** Modal calibration wizard; mirrors CalibrationWizard state, only "下一步" advances. */
export function createWizardDialog(input: InputController, stickMode: () => StickMode): (snap: InputSnapshot) => void {
  const dialog = byId<HTMLDialogElement>('wizard');
  const error = h('div', { class: 'err' });
  const run = (fn: () => void) => guarded((m) => setText(error, m), fn)();
  const steps = h('div', { class: 'steps' });
  const prompt = h('p', { class: 'prompt' });
  const status = h('p');
  const detail = h('div', { class: 'axes' });
  const summary = h('p', { class: 'muted' });
  const redo = h('button', { onclick: () => run(() => input.wizardRedo()) }, t('wiz.redo'));
  const next = h('button', { onclick: () => run(() => input.wizardNext()) }, t('wiz.next'));
  const save = h('button', { onclick: () => run(() => input.saveCalibration()) }, t('wiz.save'));
  const cancel = h('button', { onclick: () => run(() => input.cancelCalibration()) }, t('wiz.cancel'));
  dialog.append(h('h2', {}, t('wiz.title')), steps, prompt, status, detail, summary, error, h('div', { class: 'actions' }, cancel, redo, next, save));
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault(); // Esc: cancel explicitly so state and UI stay in step
    run(() => input.cancelCalibration());
  });
  let shownStep: WizardStep | null = null;

  return (snap) => {
    const w = snap.wizard;
    if (!w) {
      if (dialog.open) dialog.close();
      shownStep = null;
      return;
    }
    if (!dialog.open) dialog.showModal();
    if (w.step !== shownStep) {
      shownStep = w.step;
      setText(error, '');
      steps.replaceChildren(...WIZARD_STEPS.map((s, i) =>
        h('span', { class: s === w.step ? 'cur' : i < w.stepNumber - 1 ? 'done' : '' }, `${i + 1}. ${STEP_LABEL[s]}`)));
      setText(prompt, stepPrompt(w.step, stickMode()));
    }
    setText(status, snap.error ? `${w.status}　⚠ ${snap.error}` : w.status);
    const raw = snap.raw?.axes ?? [];
    const f = snap.frame;
    if (w.step === 'confirm' && f) {
      const pct = (v: number) => `${Math.round(v * 100)}%`;
      detail.replaceChildren(
        ...STICK_CHANNELS.map((n) => h('div', { class: 'axis' }, n, h('span', {}, pct(f[n])))),
        h('div', { class: 'axis' }, 'arm', h('span', {}, f.arm ? 'ON' : 'OFF')),
      );
    } else detail.replaceChildren(...raw.map((v, i) => {
      const travel = w.travel[i] ?? 0;
      const text = w.step === 'range' ? t('wiz.travel', { v: `${travel.toFixed(2)}${travel >= FULL_TRAVEL ? ' ✓' : ''}` }) : v.toFixed(3);
      return h('div', { class: 'axis' }, `axis ${i}`, h('span', {}, text));
    }));
    const parts = STICK_CHANNELS.map((n) => {
      const a = w.assigned[n];
      return `${n}: ${a ? `axis ${a.index}${a.inverted ? t('wiz.inverted') : ''}` : '—'}`;
    });
    setText(summary, `${parts.join('　')}　arm: ${!w.arm && w.step === 'confirm' ? t('ctrl.armKeyboard') : armText(w.arm)}　${t('ctrl.pause')}: ${armText(w.pause)}　${t('ctrl.reset')}: ${armText(w.reset)}${w.step === 'confirm' ? t('wiz.confirmNote') : ''}`);
    next.disabled = !w.canAdvance;
    next.hidden = w.step === 'confirm';
    save.hidden = w.step !== 'confirm';
    save.disabled = snap.error !== null;
    redo.hidden = w.step === 'range' || w.step === 'confirm';
  };
}
