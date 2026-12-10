import type { Key } from '../i18n/i18n';

/** What changed on the site, newest first, shown in the help (更新記錄). Each item is a translated text. */
export const CHANGELOG: readonly { date: string; items: readonly Key[] }[] = [
  { date: '2026-12-07', items: ['change.radioPrompt', 'change.textures', 'change.roadFix'] },
  { date: '2026-12-05', items: ['change.modeStars', 'change.djiSport', 'change.treesWeeds', 'change.fieldRoad', 'change.djiModes'] },
  { date: '2026-12-04', items: ['change.perf', 'change.shadowToggle', 'change.lights', 'change.fieldScenery', 'change.recordSplit', 'change.historyClear', 'change.armSkip', 'change.usbTest'] },
];
