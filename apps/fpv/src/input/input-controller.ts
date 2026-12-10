import { t } from '../i18n/i18n';
import { ArmGate, type GateState } from './arm-gate';
import { MAX_DEADZONE, validateProfile, withChannel, type ArmBinding, type AxisCal, type ModeSwitch, type Profile } from './profile';
import type { ProfileStore } from './profile-store';
import { RateMeter, type RateReading } from './rate-meter';
import { toControlFrame } from './to-control-frame';
import type { ControlFrame, DeviceInfo, InputSource, RawSample, StickChannel } from './types';
import { CalibrationWizard, type WizardView } from './wizard';

export type Connection = 'Disconnected' | 'Connected' | 'Calibrating' | 'Ready' | 'Error';

export interface InputSnapshot {
  connection: Connection;
  devices: DeviceInfo[];
  selected: string | null;
  everConnected: boolean;
  raw: RawSample | null;
  frame: ControlFrame | null; // calibrated stick positions (for display)
  flight: ControlFrame | null; // what the simulator may use (gated)
  gate: GateState;
  rate: RateReading | null;
  wizard: WizardView | null;
  profile: Profile | null;
  /** Another device of the same model whose calibration can be reused (this one has none). */
  borrowFrom: string | null;
  error: string | null; // shown to the user with what to do next
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Owns device choice, profile, calibration and the arm gate. No DOM access. */
export class InputController {
  private selected: string | null = null;
  private everConnected = false;
  private profile: Profile | null = null;
  private wizard: CalibrationWizard | null = null;
  private error: string | null = null;
  private readonly rate = new RateMeter();
  private readonly gate = new ArmGate();
  private lastGate: GateState = { armed: false, message: null, paused: true };
  private borrowable: Profile | null = null; // same-model calibration offered while this device has none
  private keyArm = false; // Space toggle, used when the profile has no arm switch
  private frameOk = false; // last tick converted the raw sample with the profile
  private recent: { now: number; raw: RawSample }[] = []; // polls since takeFlightFrames()
  /** Told when a calibration is saved or cancelled, with the device id (usage statistics). */
  onCalibration: ((result: 'saved' | 'cancelled', device: string) => void) | null = null;

  constructor(
    private readonly source: InputSource,
    private readonly store: ProfileStore | null, // null: fixed profile (dummy mode)
    private readonly fixedProfile: Profile | null = null,
  ) {}

  /** True when this radio has no arm switch bound, so Space arms it. */
  get armsWithKeyboard(): boolean {
    return this.profile !== null && !this.profile.arm && !this.wizard;
  }

  /** Space pressed: flips the keyboard arm of a radio without an arm switch (the arm gate still applies). */
  toggleKeyArm(): void {
    if (this.armsWithKeyboard) this.keyArm = !this.keyArm;
  }

  selectDevice(id: string | null): void {
    this.selected = id;
    this.keyArm = false;
    this.source.select(id);
    this.wizard = null;
    this.error = null;
    this.rate.reset();
    this.profile = this.fixedProfile;
    this.borrowable = null;
    if (id && this.store) {
      const result = this.store.load(id);
      if (result.status === 'ok') this.profile = result.profile;
      if (result.status === 'none') this.borrowable = this.store.sameModel(id);
      if (result.status === 'invalid') {
        this.error = t('input.profileInvalid', { reason: result.reason, backup: result.backupKey });
      }
    }
  }

  startCalibration(): void {
    if (this.selected) this.wizard = new CalibrationWizard(this.selected);
  }

  /** Opens the wizard at its confirm step with the same-model device's calibration; saving keeps it for this device. */
  borrowCalibration(): void {
    if (this.selected && this.borrowable) this.wizard = CalibrationWizard.reviewing(this.selected, this.borrowable);
  }

  cancelCalibration(): void {
    if (this.wizard && this.selected) this.onCalibration?.('cancelled', this.selected);
    this.wizard = null;
  }

  wizardNext(): void {
    this.wizard?.next();
  }

  wizardRedo(): void {
    this.wizard?.redo();
  }

  saveCalibration(): void {
    if (!this.wizard) return;
    const fresh = this.wizard.profile();
    const keep = { modeSwitch: this.profile?.modeSwitch, turtle: this.profile?.turtle }; // CREAFLY：重新校正不弄丟模式／翻龜開關（還合法的話）
    const merged = keep.modeSwitch || keep.turtle ? validateProfile({ ...fresh, ...(keep.modeSwitch && { modeSwitch: keep.modeSwitch }), ...(keep.turtle && { turtle: keep.turtle }) }) : fresh;
    this.apply(typeof merged === 'string' ? fresh : merged);
    this.wizard = null;
    if (this.selected) this.onCalibration?.('saved', this.selected);
  }

  editChannel(name: StickChannel, change: Partial<Pick<AxisCal, 'index' | 'inverted'>>): void {
    if (!this.profile) return;
    const next = withChannel(this.profile, name, change);
    if (typeof next === 'string') throw new Error(t('input.editFailed', { name, reason: next }));
    this.apply(next);
  }

  setDeadzone(value: number): void {
    if (!this.profile) return;
    this.apply({ ...this.profile, deadzone: Math.max(0, Math.min(MAX_DEADZONE, value)) });
  }

  /** CREAFLY：指派／取消飛控模式開關。 */
  setModeSwitch(sw: ModeSwitch | null): void {
    if (!this.profile) return;
    const { modeSwitch: _old, ...rest } = this.profile;
    const next = validateProfile(sw ? { ...rest, modeSwitch: sw } : rest);
    if (typeof next === 'string') throw new Error(t('input.editFailed', { name: 'mode switch', reason: next }));
    this.apply(next);
  }

  /** CREAFLY：指派／取消翻龜開關。 */
  setTurtle(binding: ArmBinding | null): void {
    if (!this.profile) return;
    const { turtle: _old, ...rest } = this.profile;
    const next = validateProfile(binding ? { ...rest, turtle: binding } : rest);
    if (typeof next === 'string') throw new Error(t('input.editFailed', { name: 'turtle', reason: next }));
    this.apply(next);
  }

  clearCalibration(): void {
    if (!this.selected || !this.store) return;
    this.store.remove(this.selected);
    this.profile = null;
    this.borrowable = this.store.sameModel(this.selected);
  }

  /**
   * Fast poll (every ~4 ms, independent of the display) so the update-rate reading and the
   * calibration timers see every device sample, not just one per rendered frame.
   */
  poll(now: number): RawSample | null {
    const raw = this.source.poll();
    if (raw) {
      this.everConnected = true;
      this.rate.observe(raw.t, now);
      this.wizard?.feed(raw, now);
      this.recent.push({ now, raw });
      if (this.recent.length > 256) this.recent.shift();
    }
    return raw;
  }

  /**
   * Gated stick frames for every poll since the last call (≈ 4 ms apart), oldest first, so the
   * simulation sees stick timing finer than one display frame. Uses the arm gate's latest decision;
   * a switch already OFF in a sample counts as disarmed from that sample on.
   */
  takeFlightFrames(): { now: number; frame: ControlFrame }[] {
    const polled = this.recent;
    this.recent = [];
    if (!this.profile || this.wizard || !this.frameOk) return [];
    const profile = this.profile;
    return polled.map(({ now, raw }) => {
      const f = toControlFrame(raw, profile, now, this.keyArm);
      return { now, frame: this.lastGate.armed && f.arm ? { ...f, arm: true } : { ...f, arm: false, throttle: 0 } };
    });
  }

  tick(now: number, pageActive: boolean): InputSnapshot {
    const devices = this.source.listDevices();
    if (this.selected === null) this.autoSelect(devices);
    const raw = this.poll(now);
    let frame: ControlFrame | null = null;
    let frameError: string | null = null;
    // While calibrating, only the confirm step previews the new profile; flight stays blocked.
    let active = this.profile;
    if (this.wizard) {
      active = null;
      if (this.wizard.step === 'confirm') {
        try {
          active = this.wizard.profile();
        } catch (e) {
          frameError = t('input.previewFailed', { reason: message(e) });
        }
      }
    }
    if (raw && active) {
      try {
        frame = toControlFrame(raw, active, now, this.keyArm);
      } catch (e) {
        frameError = t('input.frameFailed', { reason: message(e) });
      }
    }
    const connection: Connection = !raw
      ? 'Disconnected'
      : this.wizard ? 'Calibrating'
      : frameError || this.error ? 'Error'
      : frame ? 'Ready' : 'Connected';
    const gate = this.gate.update({ frame, connected: raw !== null, calibrated: frame !== null && !this.wizard, pageActive });
    this.lastGate = gate;
    if (gate.paused) this.keyArm = false; // like a switch: after a disconnect / blur, arm again from OFF
    this.frameOk = frame !== null && !frameError && !this.wizard;
    return {
      connection, devices, raw, frame, gate,
      selected: this.selected,
      everConnected: this.everConnected,
      flight: frame && !this.wizard ? ArmGate.apply(frame, gate) : null,
      rate: raw ? this.rate.reading(now) : null,
      wizard: this.wizard?.view() ?? null,
      profile: this.profile,
      borrowFrom: !this.profile && this.borrowable ? this.borrowable.deviceId : null,
      error: frameError ?? this.error,
    };
  }

  private apply(profile: Profile): void {
    this.store?.save(profile);
    this.profile = profile;
    this.error = null;
  }

  private autoSelect(devices: DeviceInfo[]): void {
    const last = this.store?.lastDevice();
    const remembered = devices.find((d) => d.id === last);
    if (remembered) this.selectDevice(remembered.id);
    else if (devices.length === 1) this.selectDevice(devices[0]!.id);
  }
}
