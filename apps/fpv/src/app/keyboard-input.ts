import { ArmGate, type GateState } from '../input/arm-gate';
import { KeyboardSticks } from '../input/keyboard';
import type { ControlFrame } from '../input/types';
import { isTyping } from '../ui/dom';

export interface KeyboardRead {
  frame: ControlFrame; // raw keyboard sticks (for the stick display)
  flight: ControlFrame; // after the arm gate
  gate: GateState;
}

/**
 * Keyboard fallback with its own arm gate (same rules as the radio: Space OFF→ON with
 * throttle under 5 %). Only used while no calibrated controller is ready.
 * `needIntent`: a calibrated controller dropped out — the spec pause holds until the pilot
 * presses a flight key, so an unplugged radio never silently hands over to the keyboard.
 */
export function createKeyboardInput(): (now: number, pageActive: boolean, eligible: boolean, needIntent: boolean) => KeyboardRead | null {
  const keys = new KeyboardSticks();
  const gate = new ArmGate();
  let active = false;
  let eligible = false;
  let intent = false;
  window.addEventListener('keydown', (e) => {
    if (!eligible || isTyping(e) || !KeyboardSticks.handles(e.code)) return;
    e.preventDefault(); // arrows/space would otherwise scroll or press the focused button
    intent = true;
    if (active) keys.keyDown(e.code); // the key that switches to the keyboard only switches
  });
  window.addEventListener('keyup', (e) => keys.keyUp(e.code));
  window.addEventListener('blur', () => keys.releaseAll());
  return (now, pageActive, canUse, needIntent) => {
    eligible = canUse;
    if (!canUse) intent = false;
    const isActive = canUse && (!needIntent || intent);
    if (active && !isActive) keys.releaseAll(); // controller took over: drop keyboard arm
    active = isActive;
    const frame = keys.frame(now);
    if (!isActive) {
      gate.update({ frame: null, connected: false, calibrated: false, pageActive });
      return null;
    }
    const state = gate.update({ frame, connected: true, calibrated: true, pageActive });
    return { frame, flight: ArmGate.apply(frame, state), gate: state };
  };
}
