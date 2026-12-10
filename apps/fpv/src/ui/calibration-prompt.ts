import { displayName } from '../input/device-model';
import type { InputController, InputSnapshot } from '../input/input-controller';
import { t } from '../i18n/i18n';
import { guarded, h, setText } from './dom';

type PromptView = Pick<InputSnapshot, 'connection' | 'selected' | 'wizard'>;

/**
 * When to ask the pilot to calibrate: a radio sends input but has no calibration ('Connected', no
 * wizard). Asked once per device while it stays plugged in; any answer (or Esc) keeps it quiet until the
 * page reloads or the radio is unplugged and plugged back in (that usually means "I want to fly with it").
 */
export class CalibrationPromptPolicy {
  private answered = new Set<string>();

  /** The device to ask about now, or null. `busy`: another dialog is open, so wait for it to close. */
  ask(snap: PromptView, busy: boolean): string | null {
    if (snap.connection === 'Disconnected') this.answered.clear();
    if (snap.connection !== 'Connected' || snap.wizard || !snap.selected || this.answered.has(snap.selected)) return null;
    return busy ? null : snap.selected;
  }

  answer(deviceId: string): void {
    this.answered.add(deviceId);
  }
}

/** The prompt dialog: calibrate, reuse a same-model calibration (when there is one), or keep the keyboard. */
export function createCalibrationPrompt(input: InputController): (snap: InputSnapshot) => void {
  const policy = new CalibrationPromptPolicy();
  const dialog = h('dialog', { class: 'cal-prompt' });
  const text = h('p');
  const error = h('p', { class: 'err' });
  let asking: string | null = null;
  const reply = (action: () => void) => guarded((m) => setText(error, m), () => {
    if (asking) policy.answer(asking);
    action();
    dialog.close();
  })();
  const calibrate = h('button', { onclick: () => reply(() => input.startCalibration()), autofocus: true }, t('calPrompt.calibrate')); // Enter calibrates
  const borrow = h('button', { onclick: () => reply(() => input.borrowCalibration()) });
  const keyboard = h('button', { onclick: () => reply(() => undefined) }, t('calPrompt.keyboard'));
  dialog.append(h('h2', {}, t('calPrompt.title')), text, error, h('div', { class: 'actions' }, keyboard, borrow, calibrate));
  dialog.addEventListener('cancel', () => reply(() => undefined)); // Esc: same as "keep the keyboard"
  document.body.append(dialog);

  return (snap) => {
    const busy = [...document.querySelectorAll('dialog[open]')].some((d) => d !== dialog);
    const device = policy.ask(snap, busy);
    if (device === null) {
      if (dialog.open) dialog.close(); // calibrated, unplugged or the wizard took over
      asking = null;
      return;
    }
    if (device !== asking) {
      asking = device;
      setText(error, '');
      setText(text, t('calPrompt.text', { name: displayName(device) }));
      borrow.hidden = !snap.borrowFrom;
      if (snap.borrowFrom) setText(borrow, t('calPrompt.borrow', { name: displayName(snap.borrowFrom) }));
    }
    if (!dialog.open) dialog.showModal();
  };
}
