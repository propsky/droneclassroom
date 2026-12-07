// 通道對應表。版面概念參考常見無線電的「一列一個功能」，
// 實作為本專案重寫，未複製 Betaflight 或 EdgeTX 的程式與圖。
// 偵測沿用校正精靈的相對基線：軸和按鈕一起聽，門檻用這根軸自己的行程。
import type { CoreEventMap } from '../core/events';
import type { AxisArm, ButtonFn, GamepadConfig, PadSnapshot, StickFn } from './calibration';
import { CalibrationWizard } from './calibration';
import { settleEndpoints, type AxisSpans } from './padMath';
import { PauseSwitch, type PauseBinding } from './pauseSwitch';
import { StickModePreference, type StickMode } from './stickMode';

export type ChannelMapView = CoreEventMap['calib-map'];
export type ChannelRowId = 'throttle' | 'yaw' | 'pitch' | 'roll' | 'arm' | 'pause' | 'takeoff' | 'land' | 'reset';
export type ChannelDetail = 'simple' | 'pro';

const STICKS: StickFn[] = ['throttle', 'yaw', 'pitch', 'roll'];
const SWITCHES: ButtonFn[] = ['takeoff', 'land', 'reset'];
const GUIDE: ChannelRowId[] = ['throttle', 'yaw', 'pitch', 'roll', 'arm'];

/**
 * 選單導覽已經在用的按鈕（ui/padUi.ts）：Y、SELECT 開關卡選單，START 暫停，十字鍵移動焦點。
 * 暫停不能綁在這些按鈕上，否則按一下會同時做兩件事。
 */
const MENU_BUTTONS: Record<number, string> = {
  3: 'Y（關卡選單）',
  8: 'SELECT（關卡選單）',
  12: '十字鍵上',
  13: '十字鍵下',
  14: '十字鍵左',
  15: '十字鍵右',
};
const START_BUTTON = 9;

const LABEL: Record<ChannelRowId, string> = {
  throttle: '油門',
  yaw: '偏航',
  pitch: '俯仰',
  roll: '橫滾',
  arm: '解鎖',
  pause: '暫停',
  takeoff: '起飛',
  land: '降落',
  reset: '重置',
};

interface ListenBase {
  axes: number[];
  buttons: boolean[];
}

export class ChannelPanel {
  static readonly SIMPLE_ROWS: readonly ChannelRowId[] = ['throttle', 'yaw', 'pitch', 'roll', 'arm', 'pause'];
  static readonly ALL_ROWS: readonly ChannelRowId[] = [
    'throttle',
    'yaw',
    'pitch',
    'roll',
    'arm',
    'pause',
    'takeoff',
    'land',
    'reset',
  ];

  /** 和校正精靈同一條門檻，不另寫 0.95 或固定通道。 */
  static changeThreshold(span: number): number {
    return CalibrationWizard.changeThreshold(span);
  }

  static axisLabels(index: number): { device: string; radio: string } {
    return CalibrationWizard.axisLabels(index);
  }

  static rowGroup(id: ChannelRowId): 'stick' | 'arm' | 'switch' {
    if (id === 'arm') return 'arm';
    if (id === 'takeoff' || id === 'land' || id === 'reset' || id === 'pause') return 'switch';
    return 'stick';
  }

  /** 這一列最後能寫進 GamepadConfig 的種類。解鎖、暫停兩者皆可。 */
  static accepts(id: ChannelRowId, kind: 'axis' | 'button'): boolean {
    if (id === 'arm' || id === 'pause') return true;
    if (ChannelPanel.rowGroup(id) === 'switch') return kind === 'button';
    return kind === 'axis';
  }

  /** 條的位置：-1..1 映到 0..100。不套死區，好讓小動作也看得到。兩側行程與飛行同一套算法。 */
  static barPercent(raw: number, center: number, range: number, reversed: boolean, spans?: AxisSpans): number {
    if (!Number.isFinite(raw)) return 50;
    const dev = raw - center;
    const side = dev >= 0 ? spans?.above : spans?.below;
    const span = side !== undefined && Number.isFinite(side) && side > 0 ? side : range || 1;
    const norm = dev / span;
    const clamped = Math.max(-1, Math.min(1, norm));
    const signed = reversed ? -clamped : clamped;
    return Math.round(((signed + 1) / 2) * 100);
  }

  static sourceLabels(kind: 'axis' | 'button', index: number): { device: string; radio: string; text: string } {
    if (kind === 'button') {
      return { device: `按鈕 ${index}`, radio: '', text: `按鈕 ${index}` };
    }
    const labels = ChannelPanel.axisLabels(index);
    return { device: labels.device, radio: labels.radio, text: `${labels.device}　${labels.radio}` };
  }

  private running = false;
  private detail: ChannelDetail = 'simple';
  private listening: ChannelRowId | null = null;
  private guiding = false;
  private endpointRow: ChannelRowId | null = null;
  private base: ListenBase | null = null;
  private lastAxes: number[] = [];
  private lastButtons: boolean[] = [];
  private tMin: number[] = [];
  private tMax: number[] = [];
  private sticks: Partial<Record<StickFn, number>> = {};
  private invert: Record<StickFn, boolean> = {
    throttle: false,
    yaw: false,
    pitch: false,
    roll: false,
  };
  private switches: Partial<Record<ButtonFn, number>> = {};
  private switchReverse: Partial<Record<ButtonFn, boolean>> = {};
  private arm: AxisArm | null = null;
  private armTouched = false;
  private pause: PauseBinding | null = null;
  private pauseTouched = false;
  private mode: StickMode = StickModePreference.DEFAULT;
  private centers: number[] = [];
  private ranges: number[] = [];
  /** 中心以下 / 以上的行程；0 = 這根軸沒量過（飛行用對稱 range） */
  private spanBelow: number[] = [];
  private spanAbove: number[] = [];
  private deadzone = 0.1;
  private status = '點「指定」後推動搖桿或撥開關，動一下就寫入。解鎖可以清除，不必設定。';

  get isActive(): boolean {
    return this.running;
  }

  load(config: GamepadConfig): void {
    this.sticks = { ...config.axes };
    this.invert = {
      throttle: config.invertThrottle,
      yaw: config.invertYaw === true,
      pitch: config.invertPitch,
      roll: config.invertRoll === true,
    };
    this.switches = { ...config.buttonMap };
    this.switchReverse = { ...(config.buttonReverse ?? {}) };
    this.arm = config.arm ? { ...config.arm } : null;
    this.armTouched = config.arm !== undefined;
    this.pause = config.pause ? { ...config.pause } : null;
    this.pauseTouched = config.pause !== undefined;
    this.centers = config.center.slice();
    this.ranges = config.range.slice();
    this.spanBelow = config.spanBelow?.slice() ?? [];
    this.spanAbove = config.spanAbove?.slice() ?? [];
    this.deadzone = config.deadzone;
  }

  start(): void {
    this.running = true;
  }

  stop(): void {
    this.running = false;
    this.listening = null;
    this.guiding = false;
  }

  setDetail(detail: ChannelDetail): void {
    this.detail = detail;
  }

  setDeadzone(value: number): void {
    if (!Number.isFinite(value) || value <= 0 || value >= 1) return;
    this.deadzone = value;
  }

  get stickMode(): StickMode {
    return this.mode;
  }

  /** 握法只改提示文字（「左手上下」）和「套用」按鈕用哪一組預設，不改已指定的對應 */
  setStickMode(mode: StickMode, opts: { announce?: boolean } = {}): void {
    if (this.mode === mode) return;
    this.mode = mode;
    // 打開面板時帶入上次的握法：學生沒改東西，不換狀態文字
    if (opts.announce !== false && !this.listening) {
      this.status =
        `握法改成 ${StickModePreference.label(mode)}：${StickModePreference.summary(mode)}。` +
        `一般手把按「套用 Mode ${mode} 預設」；遙控器的握法在遙控器上設定，這裡用「逐步指定」。`;
    }
  }

  listen(row: ChannelRowId): void {
    if (!this.running) return;
    if (!ChannelPanel.ALL_ROWS.includes(row)) return;
    this.listening = row;
    this.endpointRow = null;
    this.captureBase();
    this.status =
      row === 'pause'
        ? '正在指定暫停：撥一下要用來暫停的開關（撥過去＝暫停，撥回來＝繼續），或按一顆按鈕（按一下切換）。'
        : `正在指定${LABEL[row]}${this.placeHint(row)}。軸和按鈕一起聽，動一下就寫入。`;
  }

  /** 舊名稱：套用 Mode 2 的手把預設 */
  applyMode2(): void {
    this.applyModePreset(2);
  }

  /**
   * 一鍵套用一般手把（左桿 = 裝置軸 1、2，右桿 = 裝置軸 3、4）在這種握法下的猜測。
   * 握法只決定這組預設，不參與之後的偵測。
   */
  applyModePreset(mode: StickMode): void {
    const axes = StickModePreference.gamepadAxes(mode);
    this.sticks = { ...axes };
    this.invert = { throttle: false, yaw: false, pitch: false, roll: false };
    this.switches = { takeoff: 0, land: 1, reset: 2 };
    this.switchReverse = {};
    this.arm = null;
    this.armTouched = true;
    // 暫停開關若剛好在搖桿軸上就會衝突，清掉；在其他通道的開關保留
    let pauseNote = '';
    if (this.pause && this.pauseClashes()) {
      this.pause = null;
      this.pauseTouched = true;
      pauseNote = ' 暫停原本設在搖桿的軸上，已清除。';
    }
    this.listening = null;
    this.guiding = false;
    this.status =
      `已套用 ${StickModePreference.label(mode)} 的手把預設（${StickModePreference.summary(mode)}）。` +
      `編號仍是裝置軸；遙控器請用「逐步指定」。${pauseNote}`;
  }

  startGuide(): void {
    if (!this.running) return;
    this.guiding = true;
    this.listen('throttle');
    this.status = `逐步指定：先推油門${this.placeHint('throttle')}。軸和按鈕一起聽。`;
  }

  skipCurrent(): void {
    const row = this.listening;
    if (!row) return;
    if (row === 'arm') {
      this.arm = null;
      this.armTouched = true;
    }
    if (this.guiding) this.advanceGuide(row);
    else {
      this.listening = null;
      this.base = null;
      this.status = row === 'arm' ? '解鎖已略過。鍵盤與虛擬搖桿仍用開始與起飛。' : this.idleStatus();
    }
  }

  clearArm(): void {
    this.arm = null;
    this.armTouched = true;
    if (this.listening === 'arm') this.skipCurrent();
    else this.status = '解鎖已清除。飛行不會因此要求開關。';
  }

  clearPause(): void {
    this.pause = null;
    this.pauseTouched = true;
    if (this.listening === 'pause') {
      this.listening = null;
      this.base = null;
    }
    this.status = '暫停開關已清除。仍可用 START、鍵盤 P 或畫面上的暫停。';
  }

  /** 選用列的「清除」 */
  clearRow(row: ChannelRowId): void {
    if (row === 'arm') this.clearArm();
    else if (row === 'pause') this.clearPause();
  }

  toggleReverse(row: ChannelRowId): void {
    if (ChannelPanel.rowGroup(row) === 'stick') {
      const fn = row as StickFn;
      this.invert[fn] = !this.invert[fn];
      return;
    }
    if (row === 'arm') {
      if (!this.arm) return;
      this.arm = { ...this.arm, invert: this.arm.invert !== true };
      this.armTouched = true;
      return;
    }
    if (row === 'pause') {
      if (this.pause?.kind !== 'axis') return;
      this.pause = PauseSwitch.flipped(this.pause);
      this.pauseTouched = true;
      this.status = '暫停開關的方向已對調：現在撥到另一邊才是暫停。';
      return;
    }
    const fn = row as ButtonFn;
    this.switchReverse[fn] = this.switchReverse[fn] !== true;
  }

  beginEndpoints(row: ChannelRowId): void {
    if (ChannelPanel.rowGroup(row) !== 'stick') return;
    const index = this.sticks[row as StickFn];
    if (index === undefined) return;
    this.ensureSlot(index);
    const raw = this.lastAxes[index];
    const center = raw !== undefined && Number.isFinite(raw) ? raw : 0;
    this.centers[index] = center;
    this.tMin[index] = center;
    this.tMax[index] = center;
    this.endpointRow = row;
    this.listening = null;
    this.status =
      `正在量${LABEL[row]}的兩端。推到極限後按「完成」。中心是按下時的位置；` +
      '不會回中的油門停在一端也沒關係，會自動改用兩端中間。';
  }

  finishEndpoints(): void {
    const row = this.endpointRow;
    if (!row || ChannelPanel.rowGroup(row) !== 'stick') return;
    const index = this.sticks[row as StickFn];
    if (index === undefined) return;
    const pressCenter = this.centers[index] ?? 0;
    const lo = this.tMin[index] ?? pressCenter;
    const hi = this.tMax[index] ?? pressCenter;
    const settled = settleEndpoints(pressCenter, lo, hi);
    this.centers[index] = settled.center;
    this.ranges[index] = settled.range;
    while (this.spanBelow.length <= index) this.spanBelow.push(0);
    while (this.spanAbove.length <= index) this.spanAbove.push(0);
    this.spanBelow[index] = settled.below;
    this.spanAbove[index] = settled.above;
    this.endpointRow = null;
    this.status = settled.recentered
      ? `${LABEL[row]}行程已記下。按下時搖桿停在一端（像不會回中的油門），中心改用兩端中間。`
      : `${LABEL[row]}行程已記下。`;
  }

  sample(frame: PadSnapshot): void {
    if (!this.running) return;
    const axes = ChannelPanel.copyAxes(frame.axes);
    const buttons = frame.buttons.map((pressed) => !!pressed);
    this.lastAxes = axes;
    this.lastButtons = buttons;
    this.growAll(axes);
    if (this.listening && !this.base) this.captureBase();
    if (this.listening && this.base) this.detect(axes, buttons);
  }

  toConfig(base: GamepadConfig): GamepadConfig {
    const config: GamepadConfig = {
      deadzone: this.deadzone,
      invertThrottle: this.invert.throttle,
      invertPitch: this.invert.pitch,
      invertYaw: this.invert.yaw,
      invertRoll: this.invert.roll,
      axes: {
        throttle: this.sticks.throttle ?? base.axes.throttle,
        pitch: this.sticks.pitch ?? base.axes.pitch,
        yaw: this.sticks.yaw ?? base.axes.yaw,
        roll: this.sticks.roll ?? base.axes.roll,
      },
      buttonMap: {
        takeoff: this.switches.takeoff ?? base.buttonMap.takeoff,
        land: this.switches.land ?? base.buttonMap.land,
        reset: this.switches.reset ?? base.buttonMap.reset,
      },
      center: this.centers.slice(),
      range: this.ranges.slice(),
      ...ChannelPanel.spansField('spanBelow', this.spanBelow),
      ...ChannelPanel.spansField('spanAbove', this.spanAbove),
      arm: this.armTouched ? (this.arm ? { ...this.arm } : null) : base.arm ? { ...base.arm } : base.arm,
      buttonReverse: { ...this.switchReverse },
    };
    const pause = this.pauseTouched ? this.pause : base.pause;
    if (pause !== undefined) config.pause = pause ? { ...pause } : null;
    return config;
  }

  view(expo: number): ChannelMapView {
    const ids = this.detail === 'simple' ? ChannelPanel.SIMPLE_ROWS : ChannelPanel.ALL_ROWS;
    return {
      detail: this.detail,
      listening: this.listening,
      guiding: this.guiding,
      status: this.status,
      missingAxesNote: CalibrationWizard.missingAxesNote(this.lastAxes.length),
      hatNote: CalibrationWizard.HAT_NOTE,
      deadzone: this.deadzone,
      expo,
      stickMode: this.mode,
      rows: ids.map((id) => this.rowView(id)),
      rawAxes: this.lastAxes.map((raw, index) => {
        const labels = ChannelPanel.axisLabels(index);
        const base = this.base?.axes[index];
        const delta = base !== undefined && Number.isFinite(raw) ? raw - base : 0;
        return { deviceLabel: labels.device, radioLabel: labels.radio, raw, delta };
      }),
    };
  }

  private rowView(id: ChannelRowId): ChannelMapView['rows'][number] {
    const source = this.sourceOf(id);
    const labels = source
      ? ChannelPanel.sourceLabels(source.kind, source.index)
      : { device: '尚未指定', radio: '', text: '尚未指定' };
    const reversed = this.reversed(id);
    const raw = source ? this.rawOf(source) : Number.NaN;
    const center = source?.kind === 'axis' ? (this.centers[source.index] ?? 0) : 0;
    const range = source?.kind === 'axis' ? (this.ranges[source.index] ?? 1) : 1;
    const spans: AxisSpans | undefined =
      source?.kind === 'axis'
        ? { below: this.spanBelow[source.index], above: this.spanAbove[source.index] }
        : undefined;
    const below = spans?.below ?? 0;
    const above = spans?.above ?? 0;
    const pauseOn = id === 'pause' && this.pause ? PauseSwitch.isOn(this.pause, this.lastPad(), null) : null;
    const bar =
      id === 'pause'
        ? pauseOn
          ? 100
          : 0
        : source?.kind === 'button'
        ? raw > 0.5
          ? reversed
            ? 0
            : 100
          : reversed
            ? 100
            : 0
        : ChannelPanel.barPercent(raw, center, range || 1, reversed, spans);
    return {
      id,
      label: LABEL[id],
      group: ChannelPanel.rowGroup(id),
      deviceLabel: labels.device,
      radioLabel: labels.radio,
      sourceText: labels.text,
      hint: this.rowHint(id),
      reversed,
      canReverse: id !== 'pause' || this.pause?.kind === 'axis',
      bar,
      rawText: Number.isFinite(raw) ? raw.toFixed(2) : '—',
      centerText: source?.kind === 'axis' && id !== 'pause' ? center.toFixed(2) : '—',
      rangeText:
        source?.kind !== 'axis' || id === 'pause'
          ? '—'
          : below > 0 && above > 0
            ? `${below.toFixed(2)}/${above.toFixed(2)}`
            : (range || 1).toFixed(2),
      listening: this.listening === id,
      optional: id === 'arm' || id === 'pause',
      canEndpoint: ChannelPanel.rowGroup(id) === 'stick' && source?.kind === 'axis',
      endpointOn: this.endpointRow === id,
    };
  }

  private sourceOf(id: ChannelRowId): { kind: 'axis' | 'button'; index: number } | null {
    if (ChannelPanel.rowGroup(id) === 'stick') {
      const index = this.sticks[id as StickFn];
      return index === undefined ? null : { kind: 'axis', index };
    }
    if (id === 'arm') return this.arm ? { kind: this.arm.kind, index: this.arm.index } : null;
    if (id === 'pause') return this.pause ? { kind: this.pause.kind, index: this.pause.index } : null;
    const index = this.switches[id as ButtonFn];
    return index === undefined ? null : { kind: 'button', index };
  }

  private reversed(id: ChannelRowId): boolean {
    if (ChannelPanel.rowGroup(id) === 'stick') return this.invert[id as StickFn];
    if (id === 'arm') return this.arm?.invert === true;
    if (id === 'pause') return false;
    return this.switchReverse[id as ButtonFn] === true;
  }

  /** 「（左手上下）」這類握法提示；不是搖桿的列回傳空字串 */
  private placeHint(row: ChannelRowId): string {
    if (ChannelPanel.rowGroup(row) !== 'stick') return '';
    return `（${StickModePreference.placeText(this.mode, row as StickFn)}）`;
  }

  private rowHint(id: ChannelRowId): string {
    if (ChannelPanel.rowGroup(id) === 'stick') return StickModePreference.placeText(this.mode, id as StickFn);
    if (id === 'pause') {
      if (!this.pause) return '選用';
      return this.pause.kind === 'axis' ? '撥過去暫停' : '按一下切換';
    }
    return '';
  }

  private lastPad(): Pick<PadSnapshot, 'axes' | 'buttons'> {
    return { axes: this.lastAxes, buttons: this.lastButtons };
  }

  /** 暫停的軸被拿去當搖桿、或暫停的按鈕被拿去當起飛／降落／重置 */
  private pauseClashes(): boolean {
    const p = this.pause;
    if (!p) return false;
    if (p.kind === 'axis') return STICKS.some((fn) => this.sticks[fn] === p.index);
    return SWITCHES.some((fn) => this.switches[fn] === p.index);
  }

  /** 為什麼這顆按鈕不能當暫停；可以就回傳 null */
  private pauseButtonConflict(index: number): string | null {
    if (index === START_BUTTON) return '按鈕 9 是 START，本來就能暫停和繼續，不用另外設定。';
    const menu = MENU_BUTTONS[index];
    if (menu) return `按鈕 ${index} 是 ${menu}，暫停請換一顆按鈕或撥開關。`;
    for (const fn of SWITCHES) {
      if (this.switches[fn] === index) return `按鈕 ${index} 已經是${LABEL[fn]}，暫停請換一顆按鈕或撥開關。`;
    }
    return null;
  }

  /** 指定暫停：只收「不是搖桿」的軸（開關）或沒被佔用的按鈕 */
  private detectPause(axes: readonly number[], buttons: readonly boolean[], base: ListenBase): void {
    const stickAxes = new Set(STICKS.map((fn) => this.sticks[fn]).filter((i): i is number => i !== undefined));
    let best: { index: number; origin: number; raw: number; ratio: number } | null = null;
    let stickMoved: number | null = null;
    for (let i = 0; i < axes.length; i++) {
      const raw = axes[i];
      const origin = base.axes[i];
      if (raw === undefined || !Number.isFinite(raw) || origin === undefined || !Number.isFinite(origin)) continue;
      const threshold = ChannelPanel.changeThreshold(this.spanOf(i));
      const delta = raw - origin;
      if (Math.abs(delta) < threshold) continue;
      if (stickAxes.has(i)) {
        stickMoved ??= i;
        continue;
      }
      const ratio = Math.abs(delta) / threshold;
      if (!best || ratio > best.ratio) best = { index: i, origin, raw, ratio };
    }
    if (best) {
      this.assignPause(PauseSwitch.fromAxisMove(best.index, best.origin, best.raw));
      return;
    }
    // 先看「按下」的按鈕，再看「放開」的（撥到關的開關也算）。
    // 同一次取樣裡放開被拒的按鈕、又按下另一顆時，要收的是新按下那顆。
    const pressedNow: number[] = [];
    const releasedNow: number[] = [];
    for (let i = 0; i < buttons.length; i++) {
      const now = buttons[i];
      const was = base.buttons[i] ?? false;
      if (now === undefined || now === was) continue;
      (now ? pressedNow : releasedNow).push(i);
    }
    for (const i of pressedNow) {
      const conflict = this.pauseButtonConflict(i);
      if (conflict) {
        this.status = conflict;
        // 重新取基準：放開那顆按鈕不會又被當成一次動作
        this.captureBase();
        return;
      }
      this.assignPause({ kind: 'button', index: i });
      return;
    }
    for (const i of releasedNow) {
      if (this.pauseButtonConflict(i)) {
        // 放開已有用途的按鈕：不是在指定暫停，只更新基準
        this.captureBase();
        return;
      }
      this.assignPause({ kind: 'button', index: i });
      return;
    }
    if (stickMoved !== null) {
      const labels = ChannelPanel.axisLabels(stickMoved);
      const fn = STICKS.find((f) => this.sticks[f] === stickMoved);
      this.status = `${labels.device}（${labels.radio}）是${fn ? LABEL[fn] : '搖桿'}，暫停請撥一個開關或按一顆按鈕。`;
    }
  }

  private assignPause(binding: PauseBinding): void {
    this.pause = binding;
    this.pauseTouched = true;
    this.listening = null;
    this.base = null;
    this.status =
      binding.kind === 'axis'
        ? `暫停已指定為${PauseSwitch.describe(binding)}。開關撥到剛才那邊＝暫停，撥回來＝繼續。方向相反就按「反向」。`
        : `暫停已指定為${PauseSwitch.describe(binding)}。按一下暫停，再按一下繼續。`;
  }

  private rawOf(source: { kind: 'axis' | 'button'; index: number }): number {
    if (source.kind === 'button') return this.lastButtons[source.index] ? 1 : 0;
    const raw = this.lastAxes[source.index];
    return raw !== undefined && Number.isFinite(raw) ? raw : Number.NaN;
  }

  private captureBase(): void {
    if (this.lastAxes.length === 0 && this.lastButtons.length === 0) {
      this.base = null;
      return;
    }
    this.base = { axes: this.lastAxes.slice(), buttons: this.lastButtons.slice() };
  }

  private detect(axes: readonly number[], buttons: readonly boolean[]): void {
    const row = this.listening;
    const base = this.base;
    if (!row || !base) return;
    if (row === 'pause') {
      this.detectPause(axes, buttons, base);
      return;
    }
    let bestAxis: { index: number; delta: number; ratio: number } | null = null;
    for (let i = 0; i < axes.length; i++) {
      const raw = axes[i];
      if (raw === undefined || !Number.isFinite(raw)) continue;
      const origin = base.axes[i];
      if (origin === undefined) continue;
      const delta = raw - origin;
      const span = this.spanOf(i);
      const threshold = ChannelPanel.changeThreshold(span);
      if (Math.abs(delta) < threshold) continue;
      const ratio = Math.abs(delta) / threshold;
      if (!bestAxis || ratio > bestAxis.ratio) bestAxis = { index: i, delta, ratio };
    }
    let bestButton: { index: number } | null = null;
    for (let i = 0; i < buttons.length; i++) {
      const pressed = buttons[i];
      if (pressed === undefined) continue;
      const origin = base.buttons[i] ?? false;
      if (pressed !== origin && !bestButton) bestButton = { index: i };
    }
    if (!bestAxis && !bestButton) return;

    const axisOk = !!bestAxis && ChannelPanel.accepts(row, 'axis');
    const buttonOk = !!bestButton && ChannelPanel.accepts(row, 'button');
    if (axisOk && bestAxis) {
      this.assign(row, 'axis', bestAxis.index, bestAxis.delta);
      if (bestButton) this.status = `${this.status} 同時也看到按鈕 ${bestButton.index}。`;
      return;
    }
    if (buttonOk && bestButton) {
      this.assign(row, 'button', bestButton.index, bestButton.index >= 0 ? 1 : 0);
      if (bestAxis) {
        const labels = ChannelPanel.axisLabels(bestAxis.index);
        this.status = `${this.status} 同時也看到${labels.device}（${labels.radio}）。`;
      }
      return;
    }
    if (bestButton && !buttonOk) {
      this.status = `看到按鈕 ${bestButton.index}。${LABEL[row]}要的是軸，請改推搖桿。按鈕沒有被關掉。`;
    } else if (bestAxis && !axisOk) {
      const labels = ChannelPanel.axisLabels(bestAxis.index);
      this.status = `看到${labels.device}（${labels.radio}）。${LABEL[row]}要的是按鈕，請改按一顆。這根軸沒有被排除。`;
    }
  }

  private assign(row: ChannelRowId, kind: 'axis' | 'button', index: number, delta: number): void {
    let clash = '';
    if (ChannelPanel.rowGroup(row) === 'stick' && kind === 'axis') {
      const fn = row as StickFn;
      for (const other of STICKS) {
        if (other !== fn && this.sticks[other] === index) delete this.sticks[other];
      }
      this.sticks[fn] = index;
      if (this.pause?.kind === 'axis' && this.pause.index === index) {
        this.pause = null;
        this.pauseTouched = true;
        clash = ' 這根軸原本是暫停開關，已清除暫停。';
      }
      if (Math.abs(delta) >= CalibrationWizard.ABS_FLOOR) {
        this.invert[fn] = CalibrationWizard.invertFor(fn, delta);
      }
      this.ensureSlot(index);
    } else if (row === 'arm') {
      this.arm = { kind, index, invert: false };
      this.armTouched = true;
    } else if (kind === 'button') {
      const fn = row as ButtonFn;
      for (const other of SWITCHES) {
        if (other !== fn && this.switches[other] === index) delete this.switches[other];
      }
      this.switches[fn] = index;
      if (this.pause?.kind === 'button' && this.pause.index === index) {
        this.pause = null;
        this.pauseTouched = true;
        clash = ' 這顆按鈕原本是暫停，已清除暫停。';
      }
    }
    const labels = ChannelPanel.sourceLabels(kind, index);
    const written = `${LABEL[row]}已指定為${labels.text}。${clash}`;
    if (this.guiding) {
      this.status = written;
      this.advanceGuide(row);
      return;
    }
    this.listening = null;
    this.base = null;
    this.status = written;
  }

  private advanceGuide(row: ChannelRowId): void {
    const at = GUIDE.indexOf(row);
    const next = at >= 0 ? GUIDE[at + 1] : undefined;
    if (!next) {
      this.guiding = false;
      this.listening = null;
      this.base = null;
      this.status = `${this.status} 逐步指定結束。解鎖若沒設，飛行仍用開始與起飛。`;
      return;
    }
    this.listening = next;
    this.captureBase();
    this.status = `逐步指定：換${LABEL[next]}${this.placeHint(next)}。軸和按鈕一起聽。`;
  }

  private ensureSlot(index: number): void {
    while (this.centers.length <= index) this.centers.push(0);
    while (this.ranges.length <= index) this.ranges.push(1);
  }

  private growAll(axes: readonly number[]): void {
    for (let i = 0; i < axes.length; i++) {
      const raw = axes[i];
      if (raw === undefined || !Number.isFinite(raw)) continue;
      const lo = this.tMin[i];
      const hi = this.tMax[i];
      if (lo === undefined || hi === undefined || !Number.isFinite(lo) || !Number.isFinite(hi)) {
        this.tMin[i] = raw;
        this.tMax[i] = raw;
      } else {
        if (raw < lo) this.tMin[i] = raw;
        if (raw > hi) this.tMax[i] = raw;
      }
    }
  }

  private spanOf(index: number): number {
    const lo = this.tMin[index];
    const hi = this.tMax[index];
    if (lo === undefined || hi === undefined || !Number.isFinite(lo) || !Number.isFinite(hi)) return 0;
    return hi - lo;
  }

  private idleStatus(): string {
    return '點「指定」後推動搖桿或撥開關，動一下就寫入。解鎖可以清除，不必設定。';
  }

  /** 有任何一根軸量過才寫進設定；全部沒量過就不寫，存檔和以前一模一樣 */
  private static spansField<K extends 'spanBelow' | 'spanAbove'>(
    key: K,
    list: readonly number[],
  ): Partial<Record<K, number[]>> {
    if (!list.some((n) => n > 0)) return {};
    return { [key]: list.slice() } as Partial<Record<K, number[]>>;
  }

  private static copyAxes(src: readonly number[]): number[] {
    const n = Math.min(src.length, CalibrationWizard.MAX_AXES);
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const value = src[i];
      out.push(typeof value === 'number' ? value : Number.NaN);
    }
    return out;
  }
}
