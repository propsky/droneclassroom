// One source of truth for the craft: the UI shows these values and physics reads them.
// Values marked [GUESS] come from docs/spec.md and are not measured.

export const GRAVITY = 9.81; // m/s²

export interface DroneSpec {
  propInch: number;
  motorCount: number;
  motorThrustKgf: number; // per motor [GUESS]
  massKg: number; // incl. battery [GUESS]
  wheelbaseMm: number; // used for the collision radius [GUESS]
  cameraUptiltDeg: number; // default, user-adjustable [GUESS]
  dragCoeff: number; // N per (m/s)², quadratic body drag [GUESS]
  linearDrag: number; // N per m/s, rotor drag; damps drift at low speed [GUESS: literature order of magnitude]
  rateTimeConstantS: number; // first-order lag from rate target to actual rate [GUESS]
  thrustExponent: number; // thrust ∝ throttle^n; set from the hover throttle (config/drone-setup.ts)
}

export const DEFAULT_DRONE: DroneSpec = {
  propInch: 5,
  motorCount: 4,
  motorThrustKgf: 1.5,
  massKg: 0.65,
  wheelbaseMm: 220,
  cameraUptiltDeg: 25,
  dragCoeff: 0.03,
  linearDrag: 0.25, // with dragCoeff: ~40 m/s top speed at full throttle
  rateTimeConstantS: 0.03,
  thrustExponent: 2, // thrust grows with rpm² [INFERRED]
};

export const maxThrustN = (d: DroneSpec): number => d.motorCount * d.motorThrustKgf * GRAVITY;
export const collisionRadiusM = (d: DroneSpec): number => d.wheelbaseMm / 2000;

/** Throttle → total thrust: maxThrust × throttle^n (n = 2 by default; each airframe can have its own). */
export const thrustN = (d: DroneSpec, throttle: number): number =>
  maxThrustN(d) * Math.max(0, Math.min(1, throttle)) ** d.thrustExponent;

/** Throttle that exactly balances gravity when level. */
export const hoverThrottle = (d: DroneSpec): number => ((d.massKg * GRAVITY) / maxThrustN(d)) ** (1 / d.thrustExponent);
