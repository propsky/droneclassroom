import { videosOf } from '../config/videos';
import { t } from '../i18n/i18n';
import { h } from './dom';

/** "Example video: label · label" linking out in a new tab; null when the skill has none yet. */
export function videoLinks(skillId: string): HTMLElement | null {
  const videos = videosOf(skillId);
  if (!videos.length) return null;
  const links = videos.flatMap((v, i) => [...(i ? [' · '] : []), h('a', { href: v.url, target: '_blank', rel: 'noopener' }, `▶ ${v.label}`)]);
  return h('p', { class: 'videos' }, h('b', {}, `${t('skill.video')}：`), ...links);
}
