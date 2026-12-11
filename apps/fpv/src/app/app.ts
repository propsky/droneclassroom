import { getLang, t } from '../i18n/i18n';
import { collisionRadiusM, DEFAULT_DRONE } from '../config/drone';
import { activeBattery, activeFlight, activeFc, DEFAULT_SETTINGS, type UserSettings, activeDrone } from '../config/settings';
import { loadSettings, saveSettings } from '../config/settings-store';
import type { KeyValueStore } from '../input/profile-store';
import { ARENAS, type ArenaId } from '../physics/arena';
import { hasCourse, type Skill } from '../skills/types';
import { SceneView } from '../render/scene-view';
import { createAltitudeRuler } from '../ui/altitude-ruler';
import { createControllerPanel } from '../ui/controller-panel';
import { byId, errorText, isTyping, setText } from '../ui/dom';
import { toast } from '../ui/toast';
import { createFlightPanels } from '../ui/flight-panels';
import { createHistoryPanel } from '../ui/history-panel';
import { MAX_RECORD_MS } from '../record/recording';
import { createRacePanel, raceWanted } from '../ui/race-panel';
import { createOsdMenu } from '../ui/osd-menu';
import { TEACHING_DEMO_ONLY } from '../skills/realistic';
import { createKeyHelp } from '../ui/key-help';
import { createLangControl } from '../ui/lang-control';
import { createLayoutControl } from '../ui/layout';
import { createMetricsBar } from '../ui/metrics-bar';
import { createPhasePanel, type PhaseOptions } from '../ui/phase-panel';
import { createSettingsPanel } from '../ui/settings-panel';
import { createStickView } from '../ui/stick-view';
import { createStickModeControl } from '../ui/stick-mode-control';
import { startsAtOnce, syncUrl } from '../ui/url-state';
import { createTimeline } from '../ui/timeline';
import { createTrailMenu } from '../ui/trail-menu';
import { createTrailInspect } from '../ui/trail-inspect';
import { createConnectionView, createFlightModeControl, createFpsCounter, wireTabs } from '../ui/top-controls';
import { createWizardDialog } from '../ui/wizard-dialog';
import { createCalibrationPrompt } from '../ui/calibration-prompt';
import { Display } from './display';
import type { InputController } from '../input/input-controller';
import { createKeyboardInput } from './keyboard-input';
import { createCreaflyKeyHint } from '../ui/creafly-key-hint';
import { createPauseControl } from './pause-control';
import { createSoundDriver } from './sound-driver';
import { Session } from '../training/session';
import { createTrainingControls } from '../ui/training-controls';
import { createViewControls, syncCamera } from '../ui/view-controls';
import { loadViewPrefs, viewPrefsSaver } from '../ui/view-prefs';
import { Progress, progressKey, progressKeyOf } from '../training/progress';
import { attemptEvents, calibrationEvent, errorEvent, NO_ANALYTICS, skillSelectEvent, type Analytics, type AnalyticsEvent, type EventContext } from '../usage/events';
import { sideAfter, sideRate } from '../training/side-rotation';
import type { Attempt } from '../training/attempt-types';

const MAX_FRAME_MS = 250; // a long stall (debugger) must not fast-forward physics; hidden tabs pause anyway
const INPUT_POLL_MS = 4; // same as tools/usb-test.html; browsers clamp timers to ≥ 4 ms
/** Wires input → session → panels. Every panel reads the same displayed FlightSample each frame. */
export function startApp(input: InputController, storage: KeyValueStore | null, analytics: Analytics = NO_ANALYTICS): void {
  const loaded = storage ? loadSettings(storage) : { settings: DEFAULT_SETTINGS, problem: null };
  let settings: UserSettings = loaded.settings;
  const notice = toast();
  if (loaded.problem) notice(loaded.problem);
  const save = (s: UserSettings) => {
    settings = s;
    if (storage) saveSettings(storage, s);
  };
  const scene = new SceneView(byId<HTMLCanvasElement>('ext-canvas'), byId<HTMLCanvasElement>('goggle-canvas'));
  const prefs = loadViewPrefs(storage, location.search);
  const savePrefs = viewPrefsSaver(storage, prefs);
  const display = new Display(prefs.replaySpeed, (s) => {
    savePrefs({ replaySpeed: s });
    syncUrl({ speed: s === 1 ? null : String(s) }); // the address bar keeps the chosen speed
  });
  const progress = new Progress(storage);
  const stickMode = createStickModeControl(storage);
  const reported = new WeakSet<Attempt>(); // attempts already sent to statistics
  input.onCalibration = (result, device) => send(calibrationEvent(result, device));
  window.addEventListener('error', (e) => send(errorEvent(e.error ?? e.message)));
  window.addEventListener('unhandledrejection', (e) => send(errorEvent(e.reason)));
  const options: PhaseOptions = { segment: 'prep', startAltitude: 10, punchThrottle: 0.6 };
  /** The arena a skill is flown in, when it has one (drills on the grass field, big tricks in the dome). */
  const venueOf = (skill: Skill | null) => (skill?.venue ? ARENAS[skill.venue] : null);
  let inputType: EventContext['inputType'] = 'keyboard'; // what flies right now, for statistics
  const context = (): EventContext => ({ lang: getLang(), stickMode: stickMode(), inputType });
  const send = (e: AnalyticsEvent) => analytics.event(e.name, e.params);
  const training = createTrainingControls((c) => {
    send(skillSelectEvent(c, context()));
    const venue = venueOf(c.skill);
    configure({ skill: c.skill, mode: c.mode, mistake: c.mistake, side: c.side, ...(venue && { arena: venue }) });
    if (venue) byId<HTMLSelectElement>('arena-select').value = venue.id;
    if (c.skill && c.skill.level >= 2) flightMode.set('acro'); // tricks need Acro; drills keep the pilot's mode
    if (c.skill) pause.set(true); // wait for ▶ / P to start
  }, progress, storage);
  const choice = training.initial;
  const session = new Session({
    drone: activeDrone(settings), wind: settings.wind, battery: activeBattery(settings), flight: activeFlight(settings), race: raceWanted(storage), arena: venueOf(choice.skill) ?? ARENAS[prefs.arena], fc: activeFc(settings), skill: choice.skill, mode: choice.mode,
    segment: options.segment, speed: prefs.replaySpeed, startAltitude: options.startAltitude, punchThrottle: null, mistake: choice.mistake, side: choice.side,
  });
  session.onRecordingFull = (continued) => notice(t(continued ? 'rec.fullContinued' : 'rec.fullEnded', { min: MAX_RECORD_MS / 60_000 }));
  /** Any change of skill/mode/arena/options restarts the attempt; errors are shown, not thrown. */
  function configure(change: Parameters<Session['configure']>[0]): void {
    try { display.live(); session.configure(change); } catch (e) { notice(errorText(e)); }
  }
  let rotatedAfter: Attempt | null = null;
  /** Reset (R / radio): practice may switch sides first (spec: both directions are practised). */
  function nextAttempt(): void {
    const skill = session.skill;
    const last = session.log.last;
    const rate = (side: string) => sideRate(progress.get(progressKeyOf(skill!.id, side, flightMode())));
    const side = skill && session.mode === 'practice' && last !== rotatedAfter ? sideAfter(session.log.all, skill, session.side, training.rotation(), rate) : null;
    rotatedAfter = last; // switch once per attempt, not on every reset
    if (side === null || side === session.side) configure({});
    else training.setSide(side); // reconfigures and waits for ▶
  }
  let sceneArena: ArenaId = 'gym';
  const view = createViewControls(settings.camera, venueOf(choice.skill) ? { ...prefs, arena: venueOf(choice.skill)!.id } : prefs, savePrefs, {
    onArena: (id: ArenaId) => configure({ arena: ARENAS[id] }),
    onDroneScale: (s) => scene.setDroneScale(s),
    onShadows: (on) => scene.setShadows(on),
    onReset: () => nextAttempt(),
    onCamera: (camera) => {
      save({ ...settings, camera });
      settingsPanel.render(settings); // keep the settings panel's copy current
    },
  });
  scene.setDroneScale(view.droneScale);
  scene.setShadows(prefs.shadows);
  const settingsPanel = createSettingsPanel(settings, (next) => {
    const craftOrWind = JSON.stringify([settings.drone, settings.wind, settings.battery, settings.physics]) !== JSON.stringify([next.drone, next.wind, next.battery, next.physics]);
    save(next);
    settingsPanel.render(next);
    syncCamera(view, next.camera);
    try {
      if (craftOrWind) configure({ drone: activeDrone(next), wind: next.wind, battery: activeBattery(next), flight: activeFlight(next) }); // a new airframe, wind, battery or physics restarts the attempt
      session.setFc(activeFc(next)); // a skill restarts: its demo depends on the rates
    } catch (e) { notice(errorText(e)); }
  });
  const phasePanel = createPhasePanel((o) => {
    Object.assign(options, o);
    configure(o); // start height, punch and segment are skill options
  });
  // CREAFLY：穿門賽道（自由飛行、空曠草地）；打開時若不在草地，先切到草地
  const race = createRacePanel(storage, (on) => {
    const sel = byId<HTMLSelectElement>('arena-select');
    if (on && session.config.arena.id !== 'grass' && !session.skill) {
      sel.value = 'grass';
      sel.dispatchEvent(new Event('change')); // 跟自己選場地一樣：存起來、換場地
    }
    configure({ race: on });
  });
  createOsdMenu(storage); // CREAFLY：OSD 項目開關
  /** CREAFLY：擬真模式下這招的示範是用教學手感飛的（例外清單、錯誤示範）時，階段指示註明 */
  const physicsNote = (): string | null => {
    const c = session.config;
    if (!c.flight || !c.skill) return null;
    if (session.mode === 'demo' && c.mistake) return t('phase.mistakeTeaching');
    return TEACHING_DEMO_ONLY.has(c.skill.id) ? t('phase.teachingDemo') : null;
  };
  const timeline = createTimeline({
    seek: (t) => display.seek(t, session),
    playPause: () => pause.toggle(),
    restart: () => display.playback?.restart(),
    speed: (s) => { display.setSpeed(s); session.setSpeed(s); }, // one speed: replay, demo and segment
    live: () => display.live(),
    replayLast: () => session.log.last && display.replay(session.log.last),
  });
  const history = createHistoryPanel(session.log, (a) => display.replay(a), () => display.selected && display.live()); // a cleared attempt is not replayed on
  const trail = createTrailMenu(storage, () => (display.trailClearedAt = session.latest.t));
  const inspect = createTrailInspect(scene, (t) => display.seek(t, session));
  wireTabs();
  const toggles = { ghosts: byId<HTMLInputElement>('show-ghosts'), spread: byId<HTMLInputElement>('ghost-spread'), demo: byId<HTMLInputElement>('show-demo-stick'), nose: byId<HTMLInputElement>('show-nose') };
  const controller = createControllerPanel(input);

  const wizard = createWizardDialog(input, stickMode);
  const calPrompt = createCalibrationPrompt(input);
  const [sticks, panels, ruler] = [createStickView(stickMode), createFlightPanels(), createAltitudeRuler()];
  const [metrics, keyHelp, keyboard] = [createMetricsBar(), createKeyHelp(), createKeyboardInput()];
  const creaflyHint = createCreaflyKeyHint(); // CREAFLY：鍵盤起飛提示
  const [source, badge, connection, fps] = [byId('input-source'), byId('replay-badge'), createConnectionView(), createFpsCounter()] as const;
  badge.addEventListener('click', (e) => { // the "paused" (or replay) badge plays / pauses like ▶ and P
    e.stopPropagation();
    pause.toggle();
  });
  const flightMode = createFlightModeControl(choice.skill && choice.skill.level >= 2 ? 'acro' : prefs.flightMode, (m) => savePrefs({ flightMode: m }));
  createLayoutControl(storage);
  createLangControl(storage, () => session.log.all.length > 0);
  const pause = createPauseControl(display, () => nextAttempt(), !!choice.skill && !startsAtOnce(location.search), (m) => flightMode.set(m)); // P key + radio pause / reset; a maneuver waits for ▶
  const sound = createSoundDriver(storage, notice);
  let controllerWasReady = false;
  // CREAFLY：鍵盤操作、還沒解鎖時按 Space＝解鎖並開始（選了招式會先停著等 ▶／P，學生常卡在這裡按了沒反應）。
  // 已解鎖時（飛到一半按 P 暫停）不動，免得 Space 上鎖讓飛機掉下來。
  let keyboardArmed = false;
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || e.repeat || isTyping(e) || inputType !== 'keyboard' || keyboardArmed || !pause.paused || display.replaying) return;
    pause.set(false);
  });
  window.addEventListener('keydown', (e) => { // a radio calibrated without an arm switch arms with Space
    if (e.code !== 'Space' || e.repeat || isTyping(e) || !input.armsWithKeyboard) return;
    e.preventDefault(); // Space would otherwise press the focused button
    input.toggleKeyArm();
  });
  let last = performance.now();
  const poller = setInterval(() => {
    try {
      input.poll(performance.now());
    } catch (error) {
      clearInterval(poller);
      showFatal(error);
    }
  }, INPUT_POLL_MS);
  // Hidden tabs get no animation frames, so tell the arm gate right away (spec: hide/blur = disarm).
  const leave = () => input.tick(performance.now(), false);
  document.addEventListener('visibilitychange', () => document.hidden && leave());
  window.addEventListener('blur', leave);
  const frame = (now: number) => {
    try {
      const gap = Math.max(1e-6, now - last);
      const dt = Math.min(gap, MAX_FRAME_MS);
      const frameStart = last;
      last = now;
      const pageActive = document.visibilityState === 'visible' && document.hasFocus();
      const snap = input.tick(now, pageActive);
      pause.radio(snap);
      controllerWasReady ||= snap.connection === 'Ready';
      const canUseKeys = snap.connection !== 'Ready' && !snap.wizard;
      const keys = keyboard(now, pageActive, canUseKeys, controllerWasReady);
      inputType = keys ? 'keyboard' : 'radio';
      const gate = keys?.gate ?? snap.gate;
      const mode = flightMode(); // recorded in every frame, so replay flies the same mode
      const flight = keys?.flight ?? snap.flight;
      const live = { frame: keys?.frame ?? snap.frame, flight: flight && { ...flight, mode }, armed: gate.armed };
      // Every 4 ms poll lands in the simulation at its own time (scaled if this frame was clamped).
      const polled = input.takeFlightFrames().map((p) => ({ ...p.frame, mode, t: Math.max(0, Math.min(dt, ((p.now - frameStart) * dt) / gap)) }));
      const advancing = !gate.paused && !snap.wizard && !display.replaying && !pause.paused && !session.demoOver; // a finished demo stops (time, motor sound)
      if (advancing) session.advance(dt, live.flight, live.armed, keys ? [] : polled);
      display.tick(dt);
      const skill = session.skill;
      const f = display.frame(session);
      const arena = f.replaying && f.attempt ? f.attempt.arena : session.config.arena; // replay shows where it was flown
      if (arena.id !== sceneArena) scene.setArena((sceneArena = arena.id));
      // Replay and demo show the arm state they flew with; live shows the gate (a paused sample can be stale).
      const flown = f.replaying || f.sticksBy !== 'pilot'; // replay and demo show the inputs they flew with, not the idle pilot's
      const shownArmed = flown ? f.sample.input.arm : live.armed;
      // CREAFLY：鍵盤操作、看的是自己在飛（不是示範或回放）時，畫面中間提示下一步
      // 示範中（自動駕駛在飛，鍵盤不動作）：提示按 Space 換自己飛（training-controls 會切到自由練習）；
      // 暫停中：提示按 Space 開始（上面的 keydown 會解除暫停）
      keyboardArmed = !!keys && live.armed;
      const watchingDemo = !!skill && session.mode === 'demo' && !f.replaying;
      creaflyHint(!keys || snap.wizard || f.replaying || f.sample.state.crashed ? null // 墜毀時看墜毀橫幅的提示
        : watchingDemo ? 'demo'
          : pause.paused ? (live.armed ? null : 'paused')
            : flown ? null : !live.armed ? 'arm' : keys.frame.throttle < 0.05 ? 'throttle' : null);
      connection(snap.connection, snap.selected);
      setText(source, keys ? `${t(snap.connection === 'Connected' ? (snap.borrowFrom ? 'app.inputBorrow' : 'app.inputUncal') : 'app.inputKeys')}${keys.gate.message ? ` | ${keys.gate.message}` : ''}` : t(canUseKeys ? 'app.inputLost' : 'app.inputRadio'));
      keyHelp(canUseKeys);
      controller(snap, now);
      wizard(snap);
      calPrompt(snap);
      source.classList.toggle('warn-text', snap.connection === 'Connected'); // a radio is there but cannot fly yet
      sticks(flown ? f.sample.input : live.frame, shownArmed, now, toggles.demo.checked ? f.demo : null, f.sticksBy);
      settingsPanel.live(flown ? f.sample.input : live.frame); // CREAFLY：控制設定的曲線上標出目前搖桿
      panels(f.sample, shownArmed, f.rotation0, arena, view.goggle, f.replaying && f.attempt ? f.attempt.drone : session.config.drone); // weight of the craft shown
      ruler(f.upTo, f.sample, arena, collisionRadiusM(DEFAULT_DRONE));
      phasePanel({
        skill: f.skill, side: f.replaying ? f.attempt?.skill?.side ?? null : session.skill ? session.side : null,
        mode: f.replaying ? f.attempt?.mode ?? 'practice' : session.mode, tracker: f.tracker, held: session.held && !f.replaying, armed: live.armed,
        releaseAt: session.releaseAt, replaying: f.replaying, flightMode: mode, options, mistake: f.mistake, stickMode: stickMode(),
        physicsNote: physicsNote(),
      });
      timeline({
        samples: f.samples, cursorT: f.cursorT, loss: f.loss, replaying: f.replaying, playing: display.playback?.playing ?? !pause.paused,
        speed: display.replaySpeed, speedFixed: !f.replaying && !(skill && session.mode !== 'practice'), label: f.label, canReplay: session.log.last !== null,
      });
      const lastAttempt = session.log.last;
      const counted = lastAttempt && progressKey(lastAttempt);
      const passedBefore = !!counted && !!progress.get(counted)?.passed;
      const after = progress.track(lastAttempt); // each finished practice attempt counts once
      if (lastAttempt && !reported.has(lastAttempt)) {
        reported.add(lastAttempt);
        attemptEvents(lastAttempt, passedBefore, after, context()).forEach(send);
      }
      metrics(f.attempt, progress.track(f.attempt), session.log.last ? t('met.afterReset') : skill ? `${skill.name()}: ${skill.description()}` : null);
      history(session.log.all, display.selected);
      sound(f, f.sample.input.arm, f.replaying ? (display.playback?.playing ?? false) : advancing); // arm as simulated (demo, gate)
      badge.hidden = !f.replaying && !pause.paused;
      setText(badge, f.replaying ? f.label : t('app.paused'));
      inspect(f.upTo);
      scene.render(f.sample, view.rig, view.goggle, arena, {
        trail: f.upTo, ended: f.ended, ghosts: f.ghosts, ...trail(), showGhosts: toggles.ghosts.checked, spread: toggles.spread.checked, showNose: toggles.nose.checked, reference: f.reference,
        course: f.skill && hasCourse(f.skill.run) ? { marks: f.skill.run.marks(), origin: arena.start } : null,
        raceNext: session.race?.next ?? null,
      });
      race.update({ available: !session.skill, onGrass: session.config.arena.id === 'grass', view: session.race, now: session.latest.t });
      fps(now);
      requestAnimationFrame(frame);
    } catch (error) {
      clearInterval(poller);
      showFatal(error);
    }
  };
  requestAnimationFrame(frame);
}

function showFatal(error: unknown): never {
  const fatal = byId('fatal');
  fatal.hidden = false;
  fatal.textContent = t('error.fatal', { reason: error instanceof Error ? error.message : String(error) });
  throw error;
}
