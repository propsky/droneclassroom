import { windAt, type Wind } from '../physics/wind';
import { collisionRadiusM, type DroneSpec } from '../config/drone';
import { command, type FcSettings } from '../fc/command';
import { NO_HOLD, type AssistMemory } from '../fc/assisted';
import { pilotRates, type PilotAxes } from '../fc/rates';
import type { ControlFrame } from '../input/types';
import { DEG, scale } from '../math/vec3';
import type { Arena } from '../physics/arena';
import { restingAt, type DroneState } from '../physics/state';
import { STEP_MS } from '../physics/step';
import { wreckStep } from '../physics/wreck';
import { batteryReading, batteryStep, fullBattery, thrustFactor, type BatterySpec, type BatteryState } from '../physics/battery';
import { isAssisted } from '../fc/assisted';
import { maxThrustN } from '../config/drone';
import type { Command } from '../physics/step';
import { RATE_BODY, type FlightModel } from '../physics/flight-model';
import { quadThrust } from '../physics/quad';
import { NEUTRAL, type InputTimeline } from './input-timeline';
import type { FlightSample } from './sample';

export interface SimConfig {
  drone: DroneSpec;
  arena: Arena;
  fc: FcSettings;
  wind?: Wind; // none: still air (demos are always flown in still air)
  /** CREAFLY：飛行模型（預設原作的剛體模型）；擬真模型從這裡接上，見 physics/flight-model.ts */
  flight?: FlightModel;
  /** CREAFLY：擬真電池（沒有＝原作的無限電量、電壓不變）；示範不帶，見 training-run 的 batteryFor */
  battery?: BatterySpec;
}

const ZERO_ROTATION: PilotAxes = { roll: 0, pitch: 0, yaw: 0 };

/** Fixed-step simulation clock. Advancing in any chunk size gives identical results. */
export class FlightSim {
  private time = 0;
  private state: DroneState;
  private rotation: PilotAxes = ZERO_ROTATION;
  private sample: FlightSample;
  private memory: AssistMemory = NO_HOLD; // P / A modes: the spot and height being held
  private battery: BatteryState | null = null;
  /** While held the craft stays where it is (mid-air start); time and inputs still advance. */
  held = false;

  constructor(
    private config: SimConfig,
    private readonly onSample: (s: FlightSample) => void = () => {},
  ) {
    this.state = this.padState();
    this.battery = config.battery ? fullBattery(config.battery) : null;
    this.sample = this.makeSample(NEUTRAL);
  }

  get now(): number {
    return this.time;
  }

  get latest(): FlightSample {
    return this.sample;
  }

  get settings(): SimConfig {
    return this.config;
  }

  /** Runs every whole step up to `until` ms using the inputs in effect at each step. */
  advanceTo(until: number, inputs: InputTimeline): void {
    while (this.time + STEP_MS <= until) {
      const input = inputs.at(this.time);
      if (!this.held) {
        const air = this.config.wind ? windAt(this.config.wind, this.time) : undefined;
        const cmd = this.powered(command(input, this.config.fc, this.config.drone, this.state, this.memory), input);
        this.memory = cmd.memory;
        this.state = this.state.crashed // CREAFLY：墜毀後是殘骸：掉下來、停住、翻龜
          ? wreckStep(this.state, input, this.config.drone, this.config.arena, STEP_MS / 1000, this.time)
          : (this.config.flight ?? RATE_BODY).step(this.state, cmd, this.config.drone, this.config.arena, undefined, air, this.time);
        if (this.battery && this.config.battery) this.battery = batteryStep(this.battery, this.config.battery, this.state.crashed ? 0 : (quadThrust(this.state) ?? cmd.thrust), this.config.drone, STEP_MS / 1000);
        const r = pilotRates(this.state.omega);
        const dt = STEP_MS / 1000;
        this.rotation = { roll: this.rotation.roll + r.roll * dt, pitch: this.rotation.pitch + r.pitch * dt, yaw: this.rotation.yaw + r.yaw * dt };
      }
      this.time += STEP_MS;
      this.sample = this.makeSample(input);
      this.onSample(this.sample);
    }
  }

  /**
   * Back to the start pad, or to `start` (e.g. mid-air for a maneuver). Time restarts at 0. The
   * first sample keeps the last stick input unless `input` (e.g. a demo's first frame) is given.
   */
  reset(config: SimConfig = this.config, start?: DroneState, input: ControlFrame = this.sample.input): void {
    this.config = config;
    this.time = 0;
    this.state = start ?? this.padState();
    this.rotation = ZERO_ROTATION;
    this.memory = NO_HOLD;
    this.battery = config.battery ? fullBattery(config.battery) : null; // 重來＝換一顆滿電的
    this.sample = this.makeSample({ ...input, t: 0 });
  }

  setFc(fc: FcSettings): void {
    this.config = { ...this.config, fc };
  }

  private padState(): DroneState {
    return restingAt(this.config.arena.start, collisionRadiusM(this.config.drone));
  }

  /**
   * CREAFLY：電池壓降讓推力變小。自穩、手動等模式：同樣油門推力 × 倍率；DJI P／S／A 的飛控會自己補油門，
   * 只有推不到時才不夠（上限 × 倍率）。
   */
  private powered<C extends Command>(cmd: C, input: ControlFrame): C {
    if (!this.battery || !this.config.battery) return cmd;
    const k = thrustFactor(this.battery, this.config.battery);
    return { ...cmd, thrust: isAssisted(input.mode) ? Math.min(cmd.thrust, maxThrustN(this.config.drone) * k) : cmd.thrust * k };
  }

  private makeSample(input: ControlFrame): FlightSample {
    const cmd = this.powered(command(input, this.config.fc, this.config.drone, this.state, this.memory), input);
    return {
      t: this.time,
      input,
      rateTarget: scale(cmd.rateTarget, 1 / DEG),
      state: this.state,
      thrust: this.held ? 0 : (quadThrust(this.state) ?? cmd.thrust), // CREAFLY：擬真模型＝四顆馬達實際推力
      rotation: this.rotation,
      phase: 'free',
      ...(this.battery && this.config.battery && { battery: batteryReading(this.battery, this.config.battery) }),
    };
  }
}
