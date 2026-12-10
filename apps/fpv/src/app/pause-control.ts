import { RadioControls } from '../input/radio-controls';
import type { Display } from './display';
import type { InputSnapshot } from '../input/input-controller';
import { isTyping } from '../ui/dom';
import type { FlightMode } from '../fc/level';

export interface PauseControl {
  readonly paused: boolean;
  /** Play/pause: the replay if one is shown, else the live session (P key, ▶ button). */
  toggle(): void;
  /** Pause (true) or resume the replay if one is shown, else the live session. */
  set(on: boolean): void;
  /** Apply the radio's pause / reset controls (call once per frame). */
  radio(snap: InputSnapshot): void;
}

/**
 * Pause from the P key or a radio control, and reset from a radio control (R stays in the view
 * controls). During a replay, pause plays/pauses the replay instead. A pause only freezes time —
 * arm state and settings are untouched. `startPaused`: wait for ▶ / P before the first frame runs.
 */
export function createPauseControl(display: Display, reset: () => void, startPaused = false, onMode: (m: FlightMode) => void = () => {}): PauseControl {
  let paused = startPaused;
  const toggle = () => {
    if (display.playback) display.playback.togglePlay();
    else paused = !paused;
  };
  const set = (on: boolean) => {
    if (display.playback) display.playback.playing = !on;
    else paused = on;
  };
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyP' && !isTyping(e) && !e.repeat) toggle();
  });
  const controls = new RadioControls();
  return {
    get paused() {
      return paused;
    },
    toggle,
    set,
    radio(snap) {
      const usable = snap.connection === 'Ready' && !snap.wizard; // never while calibrating
      const cmd = controls.update(usable ? snap.raw : null, usable ? snap.profile : null);
      if (cmd.pause && 'toggle' in cmd.pause) toggle();
      else if (cmd.pause) set(cmd.pause.set);
      if (cmd.reset) reset();
      if (cmd.mode) onMode(cmd.mode); // CREAFLY：遙控器的模式開關
    },
  };
}
