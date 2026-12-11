import type { FlightMode } from '../fc/level';
import { t, tOr, type UiKey } from '../i18n/i18n';
import { sideName } from '../drills/text';
import { hasPhases, type LiveView, type MistakeInfo, type PhaseGuideItem, type Side, type Skill, type SkillResult, type SkillRun } from '../skills/types';
import { byId, h, setText } from './dom';
import type { StickMode } from '../input/stick-mode';
import { stickHints } from './stick-hints';
import { videoLinks } from './video-links';

export interface PhaseOptions {
  segment: string;
  startAltitude: number;
  punchThrottle: number;
}

export interface PhasePanelState {
  skill: { skill: Skill; run: SkillRun; result: SkillResult | null } | null; // null = free flight
  side: Side | null;
  mode: 'demo' | 'segment' | 'practice';
  tracker: LiveView | null; // live or replay-derived, for skills with phases
  held: boolean;
  armed: boolean;
  releaseAt: number; // throttle that releases the craft
  replaying: boolean;
  flightMode: FlightMode;
  options: PhaseOptions;
  mistake: MistakeInfo | null; // a mistake demo: its phase (or the skill card) says what goes wrong
  stickMode: StickMode; // where the hints go: which hand has the throttle and each axis
  /** CREAFLY：擬真模式下，這招的示範用的是教學手感時的說明（沒有＝null） */
  physicsNote: string | null;
}

const STATUS_HINT: Partial<Record<string, UiKey>> = {
  Ready: 'phase.ready',
  Flying: 'phase.flying',
  Recovering: 'phase.recovering',
  Completed: 'phase.completed',
  Failed: 'phase.failed',
};

const wrong = (m: MistakeInfo | null) => (m ? [h('div', { class: 'mistake' }, `✗ ${m.hint}`)] : []);

/** One card per phase with its stick hints; the mistake's hint on its phase. */
const phaseCards = (phases: readonly PhaseGuideItem[], mistake: MistakeInfo | null, mode: StickMode) => phases.map((p) => {
  const hints = stickHints(mode, p);
  return h('div', { class: 'card', 'data-phase': p.id }, h('b', {}, p.name), h('div', {}, p.goal),
    h('div', {}, t('phase.left', { v: hints.left })), h('div', {}, t('phase.right', { v: hints.right })), ...wrong(mistake?.phase === p.id ? mistake : null));
});

/** A skill without phases as one card: name (and side), what to do, what counts as success (targets are [GUESS]). */
function skillCard(skill: Skill, side: Side | null, mistake: MistakeInfo | null): HTMLElement {
  const success = tOr(`skill.${skill.id}.success`, '');
  return h('div', { class: 'card free' }, h('b', {}, `${skill.name()}${skill.sides && side ? `（${sideName(side)}）` : ''}`), h('div', {}, skill.description()),
    ...(success ? [h('div', {}, `${t('skill.success')}：${success}`)] : []), ...[videoLinks(skill.id)].filter((v) => v !== null), ...wrong(mistake));
}

/** Phase indicator: status, phase cards (or the skill card) with stick hints, and skill options (spec 階段指示). */
export function createPhasePanel(onOptions: (o: Partial<PhaseOptions>) => void): (s: PhasePanelState) => void {
  const root = byId('phase-panel');
  const statusName = h('b');
  const statusHint = h('span', { class: 'muted' });
  const cards = h('div', { class: 'cards' });
  const segment = h('select', { onchange: () => onOptions({ segment: segment.value }) });
  const alt = h('input', { type: 'number', min: 3, max: 14, step: 0.5 });
  alt.addEventListener('change', () => onOptions({ startAltitude: Number(alt.value) }));
  const punch = h('input', { type: 'number', min: 0.4, max: 1, step: 0.05 });
  punch.addEventListener('change', () => onOptions({ punchThrottle: Number(punch.value) }));
  const rows = {
    segment: [h('span', {}, t('phase.from')), segment],
    alt: [h('span', {}, t('phase.alt')), alt],
    punch: [h('span', {}, t('phase.punch')), punch],
  };
  const opts = h('div', { class: 'opts' }, ...Object.values(rows).flat());
  root.append(h('div', { class: 'status' }, h('h2', {}, t('phase.title')), statusName, statusHint), cards, opts);
  let built: { run: SkillRun | null; mistake: MistakeInfo | null; side: Side | null; stickMode: StickMode; note: string | null } | null = null;

  return (s) => {
    const run = s.skill?.run ?? null;
    const phases = run && hasPhases(run) ? run.phases : null;
    if (!built || built.run !== run || built.mistake !== s.mistake || built.side !== s.side || built.stickMode !== s.stickMode || built.note !== s.physicsNote) {
      built = { run, mistake: s.mistake, side: s.side, stickMode: s.stickMode, note: s.physicsNote };
      if (phases) cards.replaceChildren(...phaseCards(phases, s.mistake, s.stickMode), ...[s.skill && videoLinks(s.skill.skill.id)].filter((v): v is HTMLElement => !!v));
      else if (s.skill) cards.replaceChildren(skillCard(s.skill.skill, s.side, s.mistake));
      else cards.replaceChildren(h('div', { class: 'card free' }, h('b', {}, t('phase.free')), h('div', {}, t('phase.freeGoal')), h('div', {}, t('phase.freeNote'))));
      if (s.physicsNote) cards.prepend(h('div', { class: 'card free physics-note' }, s.physicsNote)); // CREAFLY
      segment.replaceChildren(...(phases ?? []).map((p, i) => h('option', { value: p.id }, i === 0 ? t('phase.whole') : p.name)));
    }
    const tr = s.tracker;
    const ids = (phases ?? []).map((p) => p.id);
    const curIdx = tr ? ids.indexOf(tr.phase) : -1;
    for (const card of cards.children) {
      const idx = ids.indexOf((card as HTMLElement).dataset.phase ?? '');
      if (idx < 0) continue;
      card.classList.toggle('cur', idx === curIdx && !tr?.finished);
      card.classList.toggle('done', idx < curIdx || (!!tr?.finished && tr.status === 'Completed'));
    }
    const r = s.skill?.result ?? null;
    const status = !s.skill ? t('phase.free') : phases ? tr?.status ?? 'Ready' : t(r?.done ? (r.success ? 'drill.passed' : 'drill.failed') : 'drill.running');
    setText(statusName, s.replaying ? t('phase.replay', { status }) : status);
    const hintKey = phases ? STATUS_HINT[status] : undefined;
    let hint = hintKey ? t(hintKey) : '';
    if (s.skill && !phases) hint = r?.done ? t('drill.retry') : r?.step ?? '';
    if (s.skill && s.held && s.armed) hint = t('phase.release', { p: (s.releaseAt * 100).toFixed(0) });
    if (s.skill && s.mode === 'demo' && !r?.done) hint = s.mistake ? t('phase.mistakeDemo', { name: s.mistake.name }) : t('phase.demo');
    if (tr?.failReason) hint = t('phase.failHint', { reason: tr.failReason });
    if (s.skill && s.skill.skill.level >= 2 && s.mode !== 'demo' && !s.replaying && ['angle', 'dji-p', 'dji-s', 'dji-a'].includes(s.flightMode)) hint = t('phase.angle');
    setText(statusHint, hint);
    const show = (row: HTMLElement[], on: boolean) => row.forEach((el) => (el.hidden = !on));
    show(rows.segment, !!phases && s.mode === 'segment');
    show(rows.alt, !!phases); // start height and punch are options of the phased tricks
    show(rows.punch, !!phases && s.mode === 'demo');
    if (document.activeElement !== segment) segment.value = s.options.segment;
    if (document.activeElement !== alt) alt.value = String(s.options.startAltitude);
    if (document.activeElement !== punch) punch.value = String(s.options.punchThrottle);
  };
}
