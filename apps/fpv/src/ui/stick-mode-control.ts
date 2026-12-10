import { t } from '../i18n/i18n';
import type { KeyValueStore } from '../input/profile-store';
import { DEFAULT_STICK_MODE, parseStickMode, STICK_MODES, type StickMode } from '../input/stick-mode';
import { byId, h } from './dom';

export const STICK_MODE_KEY = 'fpv-trainer.stickMode';

/** The stick-mode picker on the sticks panel; returns the current mode (remembered in the browser). */
export function createStickModeControl(storage: KeyValueStore | null): () => StickMode {
  const select = byId<HTMLSelectElement>('stick-mode');
  select.append(...STICK_MODES.map((m) => h('option', { value: String(m) }, t(`sticks.mode${m}`))));
  let mode = parseStickMode(storage?.getItem(STICK_MODE_KEY)) ?? DEFAULT_STICK_MODE;
  select.value = String(mode);
  select.addEventListener('change', () => {
    mode = parseStickMode(select.value) ?? DEFAULT_STICK_MODE;
    storage?.setItem(STICK_MODE_KEY, String(mode));
  });
  return () => mode;
}
