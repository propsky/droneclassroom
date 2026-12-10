import { t, tOr } from '../i18n/i18n';
import { LEVELS, SKILLS, skillsOf, type SkillEntry, type SkillKind } from '../skills/catalog';
import type { Skill } from '../skills/types';
import { byId, h, setText } from './dom';
import type { Progress } from '../training/progress';
import { sidesStatus } from '../training/side-rotation';
import { sideName } from '../drills/text';
import { videoLinks } from './video-links';
import { flightModeName } from './mode-difficulty';
import type { DrillSide } from '../drills/types';

const KIND_ICON: Record<SkillKind, string> = { path: '◎', rotation: '⟳', mixed: '◐' };

const skillName = (s: SkillEntry): string => s.skill?.name() ?? tOr(`skill.${s.id}.name`, s.name);

/** Description lines for the detail area: what it is, success, versions, notes (planned skills: what is planned). */
function details(s: SkillEntry): HTMLElement[] {
  const line = (label: string, text: string) => h('p', {}, h('b', {}, `${label}：`), text);
  const out: HTMLElement[] = [h('p', { class: 'skill-title' }, `${KIND_ICON[s.kind]} ${skillName(s)}　`, h('span', { class: 'muted' }, t(`skill.kind.${s.kind}`)))];
  const description = s.skill?.description() ?? tOr(`skill.${s.id}.desc`, '');
  if (description) out.push(h('p', {}, description));
  const success = tOr(`skill.${s.id}.success`, '');
  if (success) out.push(line(t('skill.success'), success));
  const versions = s.skill ? s.skill.mistakes().map((m) => m.name) : (s.planned?.mistakes ?? []).map((x) => tOr(`skill.${s.id}.mistake.${x}`, x));
  if (versions.length) out.push(line(t('skill.versions'), [t('skill.correct'), ...versions.map((v) => `✗ ${v}`)].join('、')));
  const videos = videoLinks(s.id);
  if (videos) out.push(videos);
  if (s.sides) out.push(h('p', { class: 'muted' }, t('skill.sides')));
  if (s.needsReference) out.push(h('p', { class: 'muted' }, t('skill.needsReference')));
  if (!s.skill) out.push(h('p', { class: 'muted' }, t('skill.planned')));
  return out;
}

/**
 * "Trick ▾" popover in the top bar: free flight plus every skill by level, numbered in the
 * suggested order. Planned skills are greyed out (details on hover) and cannot be picked.
 */
export interface SkillPick { skill: Skill | null }

/**
 * "Angle ✓ · Acro Left ✓ Right 2/5 (weak side)": ✓ alone only when every side passed; otherwise each
 * side with the weaker one marked. Empty when never practised.
 */
function progressSummary(s: SkillEntry, progress: Progress): string {
  const sides = s.skill?.sides ?? [''];
  const parts = (['angle', 'acro'] as const).map((mode) => {
    const status = sidesStatus(progress, s.id, sides, mode);
    if (status.each.every((e) => !e.progress)) return null;
    const label = flightModeName(mode);
    if (status.passed) return `${label} ✓`;
    const each = status.each.map(({ side, progress: p }) => {
      const last = p?.recent.slice(-5) ?? [];
      const text = !p ? '—' : p.passed ? '✓' : `${last.filter(Boolean).length}/${last.length}`;
      return `${side ? sideName(side as DrillSide) : ''}${text}${side && side === status.weak ? t('skill.weakSide') : ''}`;
    });
    return `${label} ${each.join(' ')}`;
  });
  return parts.filter(Boolean).join(' · ');
}

export function createSkillMenu(onPick: (p: SkillPick) => void, progress: Progress): (current: SkillPick) => void {
  const menu = byId<HTMLDetailsElement>('skill-menu');
  const summary = h('summary');
  const detail = h('div', { class: 'skill-detail' }, h('p', { class: 'muted' }, t('skill.hint')));
  const show = (s: SkillEntry | null) => detail.replaceChildren(...(s ? details(s) : [h('p', { class: 'muted' }, t('skill.hint'))]));
  const pick = (p: SkillPick) => {
    menu.open = false;
    onPick(p);
  };
  const items = new Map<string, HTMLElement>();
  const item = (s: SkillEntry, n: number) => {
    const flyable = s.skill !== null;
    const el = h('button', { class: `skill-item${flyable ? '' : ' planned'}`, 'aria-disabled': String(!flyable), title: flyable ? '' : t('skill.planned'),
      onclick: () => s.skill && pick({ skill: s.skill }) },
    h('span', { class: 'n' }, String(n)), h('span', { class: 'name' }, skillName(s), h('span', { class: 'progress' })), h('span', { class: 'kind', title: t(`skill.kind.${s.kind}`) }, KIND_ICON[s.kind]));
    el.addEventListener('mouseenter', () => show(s));
    el.addEventListener('focus', () => show(s));
    items.set(s.id, el);
    return el;
  };
  const free = h('button', { class: 'skill-item', onclick: () => pick({ skill: null }) }, h('span', { class: 'n' }), h('span', { class: 'name' }, t('phase.free')));
  free.addEventListener('mouseenter', () => show(null));
  const levels = LEVELS.map((level) => {
    const list = skillsOf(level);
    const built = list.filter((s) => s.skill).length;
    return h('div', { class: 'skill-level' },
      h('div', { class: 'skill-level-head' }, `${level} ${t(`skill.level.${level}`)}`, h('span', { class: 'muted' }, `${built}/${list.length}`)),
      ...list.map((s, i) => item(s, i + 1)));
  });
  menu.append(summary, h('div', { class: 'menu-body skill-body' }, h('div', { class: 'skill-list' }, free, ...levels), detail));
  document.addEventListener('pointerdown', (e) => menu.open && !menu.contains(e.target as Node) && (menu.open = false));
  menu.addEventListener('toggle', () => { // progress changes between openings
    if (!menu.open) return;
    for (const s of SKILLS) {
      const el = items.get(s.id)?.querySelector('.progress');
      if (el) setText(el as HTMLElement, progressSummary(s, progress));
    }
  });

  return (current) => {
    const s = SKILLS.find((x) => x.skill && x.skill === current.skill) ?? null;
    setText(summary, `${t('top.maneuver')}：${s ? `${s.level}-${skillsOf(s.level).indexOf(s) + 1} ${skillName(s)}` : t('phase.free')} ▾`);
    free.classList.toggle('on', !s);
    for (const [id, el] of items) el.classList.toggle('on', id === s?.id);
  };
}
