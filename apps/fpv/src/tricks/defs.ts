import type { Step, StepThrottle, TrickDef } from './types';

/**
 * Level 2 (mixed) and Level 3 tricks as step data (FPV Training Matrix §3, §4 and §14.2). Every
 * number is [GUESS]: the contract test checks that each correct demo passes and each mistake shows.
 */
const settle = (ms = 300): Step => ({ kind: 'hold', ms, throttle: 'hover' });
const level: Step = { kind: 'level' };
const rot = (axis: 'roll' | 'pitch' | 'yaw', dir: 1 | -1, deg: number, throttle: StepThrottle, stick = 1): Step => ({ kind: 'rotate', axis, dir, deg, throttle, stick });
const swap = (steps: readonly Step[], i: number, step: Step): Step[] => steps.map((s, j) => (j === i ? step : s));

const halfRoll: Step[] = [settle(400), rot('roll', 1, 180, 0.15), { kind: 'hold', ms: 300, throttle: 0.05 }, rot('roll', 1, 180, 0.2), level];
const barrelRoll = (pitch: number): Step[] => [settle(), { kind: 'rotate', axis: 'roll', dir: 1, deg: 360, throttle: 0.8, stick: 0.8, also: { pitch: -pitch } }, level]; // roll with pitch: round an imaginary tube (#71)
const dive: Step[] = [settle(), rot('pitch', 1, 90, 0.15), { kind: 'hold', ms: 1200, throttle: 0.25 }, rot('pitch', -1, 90, 0.9), level];
const reverseDive: Step[] = [settle(), rot('pitch', -1, 80, 0.05), { kind: 'hold', ms: 1600, pitch: -80, throttle: 0.1 }, level]; // nose to the sky, tail first down (#12)
const stall = (cut: number, hang: Step): Step[] => [settle(), rot('pitch', -1, 60, 0.9), { kind: 'hold', until: 'slow', pitch: -60, throttle: 0.9 }, hang, { kind: 'hold', ms: 300, pitch: -60, throttle: cut }, level]; // punch up nose-high, cut at the top, hang (#15)
const flare: Step[] = [{ kind: 'hold', ms: 300, throttle: 'altitude' }, rot('pitch', -1, 55, 'altitude'), { kind: 'hold', until: 'slow', throttle: 'altitude' }, level];
const splitS: Step[] = [settle(), rot('roll', 1, 180, 0.12), rot('pitch', -1, 180, 0.5), level];
const immelmann: Step[] = [settle(), rot('pitch', -1, 180, 0.7, 0.35), rot('roll', 1, 180, 0.3), level]; // a climbing half loop, then a half roll
const powerLoop: Step[] = [settle(), rot('pitch', -1, 360, { up: 0.8, down: 0.05 }, 0.5), level]; // throttle on the bottom half, off over the top
const knifeEdge = (throttle: number): Step[] => [settle(), { kind: 'hold', ms: 150, throttle: 0.6 }, rot('roll', 1, 85, throttle), { kind: 'hold', ms: 600, roll: 85, throttle }, rot('roll', -1, 85, 0.5), level]; // a small pop up, then ~85° on its side through the gap (4AX: no lift, it coasts and drops), straight back level (#56)
const reverseSplitS: Step[] = [settle(), rot('roll', 1, 180, 0.12), rot('pitch', -1, 180, 0.5), level]; // a Split-S entered flying backward (#69)
const rewind = (punch: number): Step[] => [settle(), rot('pitch', -1, 60, punch), { kind: 'hold', until: 'slow', pitch: -60, throttle: punch }, { kind: 'hold', ms: 1500, pitch: -35, throttle: 'altitude' }, level]; // brake nose-up, then fly back along the line
const ticToc = (amp: number[], throttle = 0.5): Step[] => [settle(), ...amp.map((deg, i) => rot('pitch', i % 2 ? 1 : -1, deg, throttle)), level];

export const TRICKS: readonly TrickDef[] = [
  {
    id: 'half-roll', name: 'Half Roll', level: 2, kind: 'rotation', sides: ['right', 'left'], start: { altitude: 10, speed: 4 }, steps: halfRoll,
    goal: { rotations: { roll: 360 }, inverted: { ms: 200 }, exitHeading: 'same', maxLoss: 4 } /* inverted it must fall */, timeoutMs: 8000,
    mistakes: [{ id: 'over-rotate', steps: swap(swap(halfRoll, 1, rot('roll', 1, 230, 0.15)), 3, rot('roll', 1, 130, 0.2)), fails: true }],
  },
  {
    id: 'barrel-roll', name: 'Barrel Roll', level: 2, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 10, speed: 6 }, venue: 'dome', steps: barrelRoll(0.3),
    goal: { rotations: { roll: 360, pitch: -45 }, exitHeading: 'same', maxLoss: 3 }, timeoutMs: 8000,
    mistakes: [{ id: 'pure-roll', steps: barrelRoll(0), fails: true }], // no pitch: an axial roll, not a barrel roll
  },
  {
    id: 'dive', name: 'Dive', level: 2, kind: 'mixed', sides: null, start: { altitude: 20, speed: 5 }, venue: 'dome', steps: dive,
    goal: { rotations: { pitch: 90 }, minDrop: 5, minAltitude: 3, exitHeading: 'same' }, timeoutMs: 10_000,
    mistakes: [{ id: 'late-pullout', steps: swap(dive, 2, { kind: 'hold', ms: 2600, throttle: 0.25 }), fails: true }],
  },
  {
    id: 'reverse-dive', name: 'Reverse Dive', level: 2, kind: 'mixed', sides: null, start: { altitude: 20, speed: 3 }, venue: 'dome', steps: reverseDive,
    goal: { rotations: { pitch: -80 }, noseUpFall: { ms: 800 }, minDrop: 6, minAltitude: 3, exitHeading: 'same' }, timeoutMs: 10_000,
    mistakes: [{ id: 'late-recovery', steps: swap(reverseDive, 2, { kind: 'hold', ms: 2600, pitch: -80, throttle: 0.1 }), fails: true }],
  },
  {
    id: 'stall', name: 'Stall', level: 2, kind: 'mixed', sides: null, start: { altitude: 10, speed: 7 }, venue: 'dome',
    steps: stall(0.05, { kind: 'hold', until: 'apex', pitch: -60, throttle: 0.05 }),
    goal: { rotations: { pitch: -60 }, minGain: 1, stall: { maxSpeed: 2.5, ms: 300 }, maxLoss: 3 }, timeoutMs: 10_000,
    mistakes: [{ id: 'no-cut', steps: stall(0.9, { kind: 'hold', ms: 1000, pitch: -60, throttle: 0.9 }), fails: true }], // keeps the throttle: no hang at the top
  },
  {
    id: 'flare', name: 'Flare', level: 2, kind: 'mixed', sides: null, start: { altitude: 5, speed: 8 }, venue: 'dome', steps: flare,
    goal: { rotations: { pitch: -55 }, stopWithin: 10, maxLoss: 1 }, timeoutMs: 8000,
    mistakes: [{ id: 'weak-flare', steps: swap(flare, 1, rot('pitch', -1, 20, 'altitude')), fails: true }],
  },
  {
    id: 'split-s', name: 'Split-S', level: 3, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 15, speed: 6 }, venue: 'dome', steps: splitS,
    goal: { rotations: { roll: 180, pitch: -180 }, exitHeading: 'reversed', minAltitude: 3 }, timeoutMs: 10_000,
    mistakes: [{ id: 'early-pull', steps: swap(splitS, 1, rot('roll', 1, 100, 0.12)), fails: true }], // pulls before it is inverted
  },
  {
    id: 'immelmann', name: 'Immelmann', level: 3, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 8, speed: 7 }, venue: 'dome', steps: immelmann,
    goal: { rotations: { pitch: -180, roll: 180 }, exitHeading: 'reversed', minGain: 2 }, timeoutMs: 10_000,
    mistakes: [{ id: 'no-climb', steps: swap(immelmann, 1, rot('pitch', -1, 180, 0.2, 0.35)), fails: true }],
  },
  {
    id: 'power-loop', name: 'Power Loop', level: 3, kind: 'mixed', sides: null, start: { altitude: 15, speed: 7 }, venue: 'dome', steps: powerLoop,
    goal: { rotations: { pitch: -360 }, exitHeading: 'same', minGain: 3, maxLoss: 2 }, timeoutMs: 10_000,
    mistakes: [{ id: 'flat-throttle', steps: swap(powerLoop, 1, rot('pitch', -1, 360, 0.6, 0.5)), fails: true }], // the same throttle all round: pushed down over the top
  },
  {
    id: 'reverse-split-s', name: 'Reverse Split-S', level: 3, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 15, speed: -5 }, venue: 'dome', steps: reverseSplitS,
    goal: { rotations: { roll: 180, pitch: -180 }, exitHeading: 'reversed', minAltitude: 3 }, timeoutMs: 10_000,
    mistakes: [{ id: 'early-pull', steps: swap(reverseSplitS, 1, rot('roll', 1, 100, 0.12)), fails: true }], // pulls before it is inverted
  },
  {
    id: 'knife-edge', name: 'Knife Edge', level: 3, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 10, speed: 8 }, venue: 'dome', steps: knifeEdge(0.1),
    goal: { rotations: { roll: 85 }, bankHold: { deg: 75, ms: 500 }, maxLateral: 3, maxLoss: 2 }, timeoutMs: 10_000,
    mistakes: [{ id: 'throttle-on', steps: knifeEdge(0.5), fails: true }], // thrust on its side pushes it off the line
  },
  {
    id: 'rewind', name: 'Rewind', level: 3, kind: 'mixed', sides: null, start: { altitude: 10, speed: 8 }, venue: 'dome', steps: rewind(0.6),
    goal: { rotations: { pitch: -60 }, backSpeed: 3, maxLateral: 2, maxLoss: 2, exitHeading: 'same' }, timeoutMs: 10_000,
    mistakes: [{ id: 'no-punch', steps: rewind(0.15), fails: true }], // brakes without throttle: sinks and barely goes back
  },
  {
    id: 'tic-toc', name: 'Tic-Toc', level: 3, kind: 'mixed', sides: null, start: { altitude: 10, speed: 0 }, steps: ticToc([45, 90, 90, 90, 90, 45]),
    goal: { rotations: { pitch: -45 }, swings: 5, maxDrift: 3, maxLoss: 1.5 }, timeoutMs: 12_000,
    mistakes: [{ id: 'sinking', steps: ticToc([45, 90, 90, 90, 90, 45], 0.25), fails: true }], // too little throttle on each swing
  },
];
