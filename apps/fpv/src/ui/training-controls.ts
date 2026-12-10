import { t } from '../i18n/i18n';
import { byId, h, isTyping } from './dom';
import { modeLabel, type TrainingMode } from '../training/attempt-log';
import { createSkillMenu } from './skill-menu';
import { syncUrl } from './url-state';
import type { Progress } from '../training/progress';
import { sideOf, skillById } from '../skills/catalog';
import { sideName } from '../drills/text';
import type { Skill } from '../skills/types';
import type { KeyValueStore } from '../input/profile-store';
import { SIDE_ROTATIONS, type SideRotation } from '../training/side-rotation';

export interface TrainingChoice {
  skill: Skill | null; // null = free flight
  mode: TrainingMode;
  mistake: string | null; // demo mode: which mistake to show (null = the correct move)
  side: string | null; // for skills with sides
}

const MODES: readonly TrainingMode[] = ['demo', 'segment', 'practice'];
const ROTATION_KEY = 'fpv-trainer.sideRotation';

export interface TrainingControls {
  initial: TrainingChoice;
  /** How practice switches sides between attempts (skills with sides). */
  rotation(): SideRotation;
  /** Picks a side as if chosen in the menu (reconfigures and waits for ▶). */
  setSide(side: string): void;
}

/**
 * Topbar skill menu, mode, version and side pickers, keys 1–3, and bookmarks
 * (?skill=…, or the older ?maneuver= / ?drill=, &mode=&mistake=&side=). Everything offered comes from the skill.
 */
export function createTrainingControls(onChange: (c: TrainingChoice) => void, progress: Progress, storage: KeyValueStore | null): TrainingControls {
  const modeSel = byId<HTMLSelectElement>('mode-select');
  const modeWrap = byId('mode-wrap');
  const mistakeSel = byId<HTMLSelectElement>('mistake-select');
  const mistakeWrap = byId('mistake-wrap');
  const sideSel = byId<HTMLSelectElement>('side-select');
  const sideWrap = byId('side-wrap');
  const rotationSel = byId<HTMLSelectElement>('rotation-select');
  const rotationWrap = byId('rotation-wrap');
  rotationSel.append(...SIDE_ROTATIONS.map((r) => h('option', { value: r }, t(`side.rotation.${r}`))));
  rotationSel.value = SIDE_ROTATIONS.find((r) => r === storage?.getItem(ROTATION_KEY)) ?? 'fixed';
  rotationSel.addEventListener('change', () => storage?.setItem(ROTATION_KEY, rotationSel.value));
  modeSel.append(...MODES.map((m, i) => h('option', { value: m }, `${i + 1} ${modeLabel(m)}`)));
  const params = new URLSearchParams(location.search);
  const choice: TrainingChoice = {
    skill: skillById(params.get('skill') ?? params.get('drill') ?? params.get('maneuver')),
    mode: MODES.find((m) => m === params.get('mode')) ?? 'demo',
    mistake: params.get('mistake'),
    side: params.get('side'),
  };
  const sync = () => {
    const skill = choice.skill;
    skillMenu(choice);
    if (skill && !skill.modes.includes(choice.mode)) choice.mode = 'practice'; // e.g. drills have no segments
    modeSel.value = choice.mode;
    modeWrap.hidden = !skill;
    for (const o of modeSel.options) o.disabled = !!skill && !skill.modes.includes(o.value as TrainingMode);
    const mistakes = skill?.mistakes() ?? [];
    if (!mistakes.some((x) => x.id === choice.mistake)) choice.mistake = null;
    mistakeSel.replaceChildren(h('option', { value: '' }, t('mistake.correct')), ...mistakes.map((x) => h('option', { value: x.id }, `✗ ${x.name}`)));
    mistakeSel.value = choice.mistake ?? '';
    mistakeWrap.hidden = !mistakes.length || choice.mode !== 'demo';
    choice.side = skill ? sideOf(skill, choice.side) : null;
    sideSel.replaceChildren(...(skill?.sides ?? []).map((s) => h('option', { value: s }, sideName(s))));
    sideSel.value = choice.side ?? '';
    sideWrap.hidden = !skill?.sides;
    rotationWrap.hidden = !skill?.sides || choice.mode !== 'practice';
  };
  /** The address bar shows this choice (old ?drill= / ?maneuver= links become ?skill=). */
  const shareable = () => {
    const skill = choice.skill;
    syncUrl({
      skill: skill?.id ?? null, drill: null, maneuver: null, mode: skill ? choice.mode : null,
      mistake: skill && choice.mode === 'demo' ? choice.mistake : null, side: skill?.sides ? choice.side : null,
    });
  };
  const skillMenu = createSkillMenu((p) => set(p), progress);
  const set = (c: Partial<TrainingChoice>) => {
    Object.assign(choice, c);
    sync();
    shareable();
    onChange({ ...choice });
  };
  modeSel.addEventListener('change', () => set({ mode: modeSel.value as TrainingMode }));
  mistakeSel.addEventListener('change', () => set({ mistake: mistakeSel.value || null }));
  sideSel.addEventListener('change', () => set({ side: sideSel.value }));
  window.addEventListener('keydown', (e) => {
    const n = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code);
    if (n >= 0 && choice.skill && !isTyping(e) && !e.repeat) set({ mode: MODES[n]! }); // a mode the skill lacks becomes practice
    // CREAFLY：看示範時按 Space（鍵盤的 arm）＝換自己飛：切到自由練習，這一下同時 arm
    if (e.code === 'Space' && choice.skill && choice.mode === 'demo' && !isTyping(e) && !e.repeat) set({ mode: 'practice' });
  });
  sync();
  shareable();
  return { initial: { ...choice }, rotation: () => rotationSel.value as SideRotation, setSide: (side) => set({ side }) };
}
