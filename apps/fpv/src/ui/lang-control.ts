import { getLang, LANG_NAME, LANGS, t, type Lang } from '../i18n/i18n';
import type { KeyValueStore } from '../input/profile-store';
import { byId, h } from './dom';

export const LANG_KEY = 'fpv-trainer.lang';

/**
 * Language picker. Switching reloads the page (every panel is built once in the chosen
 * language), so it asks first when attempts in memory would be lost.
 */
export function createLangControl(storage: KeyValueStore | null, hasUnsavedHistory: () => boolean): void {
  const select = byId<HTMLSelectElement>('lang-select');
  select.append(...LANGS.map((l) => h('option', { value: l }, LANG_NAME[l])));
  select.value = getLang();
  select.addEventListener('change', () => {
    const lang = select.value as Lang;
    if (hasUnsavedHistory() && !window.confirm(t('lang.confirm'))) {
      select.value = getLang();
      return;
    }
    storage?.setItem(LANG_KEY, lang);
    const url = new URL(location.href);
    url.searchParams.set('lang', lang); // also covers dummy mode, which saves nothing
    location.assign(url.toString());
  });
}
