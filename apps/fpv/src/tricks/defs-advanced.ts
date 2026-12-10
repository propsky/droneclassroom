import type { RateAxis } from '../fc/rates';
import type { Step, StepThrottle, TrickDef } from './types';
import type { OrbitSpec } from './orbit';
import type { OrbitGoal } from './orbit-judge';

/**
 * Tricks from the Tricktionary (docs/reference/skills.md, #numbers below) that the step engine can
 * fly: Levels 2–5. Levels are a draft for the user to confirm; every number is [GUESS], and the
 * contract test checks that each correct demo passes and each mistake shows.
 */
const settle: Step = { kind: 'hold', ms: 300, throttle: 'hover' };
const punch = (ms = 250, throttle = 0.85): Step => ({ kind: 'hold', ms, throttle });
const level: Step = { kind: 'level' };
const coast = (ms: number, throttle: StepThrottle = 0.05): Step => ({ kind: 'hold', ms, throttle });
const rot = (axis: RateAxis, dir: 1 | -1, deg: number, throttle: StepThrottle, also?: Partial<Record<RateAxis, number>>, stick = 1): Step =>
  ({ kind: 'rotate', axis, dir, deg, throttle, stick, ...(also && { also }) });
const loop = { up: 0.8, down: 0.05 } as const; // throttle on the bottom of a loop, off over the top
const DIAG = 255; // a 360° turn about a 45° axis shows as ~255° on each of its two body axes

const tornadoDive = (spin: number): Step[] => [settle, rot('pitch', 1, 90, 0.15), spin ? rot('roll', 1, spin, 0.15) : coast(1200, 0.15), rot('pitch', -1, 90, 0.9), level];
const lookBack = (deg: number): Step[] => [settle, rot('pitch', -1, deg, 0.6), coast(400, 0.1), rot('pitch', 1, deg, 0.5), level];
const flippyFloppy = (pause: number): Step[] => {
  const half = (dir: 1 | -1): Step[] => [rot('pitch', dir, 180, 0.1), ...(pause ? [dir < 0 ? coast(pause) : { kind: 'hold', ms: pause, pitch: 0, roll: 0, throttle: 0.85 } as Step] : [])]; // pause inverted on low throttle, upright level on a punch
  return [settle, ...half(-1), ...half(1), ...half(-1), ...half(1), level];
};
const caliSlide = (roll: number): Step[] => [{ kind: 'hold', ms: 300, throttle: 'altitude' }, rot('yaw', 1, 90, 'altitude', roll ? { roll } : undefined), { kind: 'hold', ms: 700, throttle: 'altitude' }, level];
const throwBack = (thr: number): Step[] => [settle, rot('pitch', -1, 100, thr), { kind: 'hold', ms: 500, throttle: thr }, rot('pitch', 1, 100, 0.4), level];
const sideLoop = (roll: number): Step[] => [settle, rot('pitch', -1, 360, loop, roll ? { roll } : undefined, 0.5), level];
const corkscrew = (yaw: number): Step[] => [settle, rot('pitch', -1, 30, 0.8), rot('roll', 1, 360, 0.7, yaw ? { yaw, pitch: -0.15 } : undefined, 0.8), level];
const wackyRoll = (yaw: number): Step[] => [settle, rot('pitch', -1, 70, 0.9), { kind: 'hold', ms: 600, throttle: 0.9 }, rot('roll', 1, 360, 0.05, yaw ? { yaw } : undefined), level];
const sidewaysRewind = (thr: number): Step[] => [settle, rot('roll', -1, 50, thr), { kind: 'hold', until: 'slow', roll: -50, throttle: thr }, { kind: 'hold', ms: 1500, roll: -30, throttle: 'altitude' }, level];
const shoveIt = (deg: number): Step[] => [settle, rot('roll', 1, 30, 0.9), punch(300, 0.9), rot('roll', -1, 30, 0.3), rot('yaw', 1, deg, 0.1), level];
const diagonal = (main: RateAxis, dir: 1 | -1, other: RateAxis, otherStick: number, deg = DIAG): Step[] =>
  [settle, punch(), rot(main, dir, deg, 0.1, otherStick ? { [other]: otherStick } : undefined), level];
const juicyFlick = (yaw: number): Step[] => [settle, punch(300, 0.9), rot('pitch', -1, 180, 0.1, yaw ? { yaw } : undefined), coast(300), rot('pitch', 1, 180, 0.4, yaw ? { yaw: -yaw } : undefined), level];
const invertedYawSpin = (deg: number, flipFirst = 0): Step[] => [
  settle, punch(300, 0.9), ...(flipFirst ? [rot('pitch', -1, flipFirst, 0.1)] : [rot('roll', 1, 180, 0.1)]), rot('yaw', 1, deg, 0.05),
  ...(flipFirst ? [rot('pitch', -1, 180, 0.3)] : [rot('roll', 1, 180, 0.3)]), level,
];
const matty = (flips: number, roll: number, hold: number): Step[] => [
  settle, punch(200, 0.9), rot('pitch', -1, 185 + 360 * (flips - 1), 0.9), { kind: 'hold', ms: hold, throttle: 0.1 },
  ...(roll ? [rot('roll', 1, roll, 0.1)] : []), rot('pitch', -1, 175, 0.4), level,
];
// Knife edge family (#57–#60): a 4AX has no lift, so each pops up a little, banks ~85° and coasts.
const KE = 85;
const onEdge = (ms: number): Step => ({ kind: 'hold', ms, roll: KE, throttle: 0.1 });
const POP = 0.6; // a little climb first (150 ms at 60 % ≈ +0.8 m)
const edgeIn = (pop: number): Step[] => [settle, ...(pop ? [punch(pop, POP)] : []), rot('roll', 1, KE, 0.1)];
const butterKnife = (pop: number): Step[] => [...edgeIn(pop), onEdge(450), rot('roll', -1, KE, 0.6), level];
const knifeEdgeRoll = (stopOnEdge: boolean): Step[] => stopOnEdge
  ? [...edgeIn(150), onEdge(250), rot('roll', 1, 360, 0.1), onEdge(250), rot('roll', -1, KE, 0.6), level]
  : [...edgeIn(150), onEdge(250), rot('roll', 1, 360 - KE, 0.1), level]; // rolls on round to level: never back on edge
const tidwell = (onSide: boolean): Step[] => onSide
  ? [...edgeIn(150), onEdge(200), rot('pitch', -1, 360, 0.1), onEdge(200), rot('roll', -1, KE, 0.6), level]
  : [settle, punch(150, POP), rot('pitch', -1, 360, 0.1), level];
const knifeEdgeBackFlip = (thr: number): Step[] => [...edgeIn(150), onEdge(400), rot('roll', -1, KE, thr), punch(200, thr), rot('pitch', -1, 360, 0.1), level];
// #87: upside down a 4AX's thrust points down, so it cannot hold height there — thrown up first, it
// swings pitch while yawing on idle throttle through the rise and fall, then rolls upright.
const invertedTicToc = (yaw: number): Step[] => [
  settle, punch(450, 0.9), rot('roll', 1, 180, 0.05),
  ...[40, 80, 80, 80, 40].map((deg, i) => rot('pitch', i % 2 ? 1 : -1, deg, 0.05, yaw ? { yaw } : undefined)),
  rot('roll', 1, 180, 0.3), level,
];
// Trippy Spin (#89–#92): round the grey tree, nose out, thrust tilted ~70° towards it (a 4AX has no
// lift: the thrust holds the height and pulls round the circle). Radius 5 m → about 11.6 m/s.
const TRIPPY: OrbitSpec = { tree: 'grey', radius: 5, tiltDeg: 70, dir: 1, height: 4 };
const orbit = (laps: number, dir: 1 | -1 = 1, tiltDeg = TRIPPY.tiltDeg): Step => ({ kind: 'orbit', laps, ...TRIPPY, tiltDeg, dir });
const trippyGoal = (o: Partial<OrbitGoal> = {}): OrbitGoal => ({ tree: 'grey', radius: TRIPPY.radius, tol: 1.5, laps: 2, minTilt: 60, facingDeg: 35, share: 0.7, ...o });
const trippyStart = { altitude: TRIPPY.height, speed: 0, orbit: TRIPPY };
const trippyFlip = (dir: 1 | -1, back: boolean): Step[] => [orbit(1), { kind: 'rotate', axis: 'pitch', dir, deg: 360, throttle: 0.3, leadDeg: 0 }, ...(back ? [orbit(1)] : []), level]; // the orbit takes over at once: no carry-over
const rubik = (roll: boolean): Step[] => [settle, punch(300, 0.9), rot('pitch', -1, 90, 0.05), rot('yaw', 1, 90, 0.05), ...(roll ? [rot('roll', 1, 90, 0.05)] : []), level];

export const ADVANCED_TRICKS: readonly TrickDef[] = [
  // ── Level 2
  {
    id: 'tornado-dive', name: 'Tornado Dive', level: 2, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 25, speed: 4 }, venue: 'dome', steps: tornadoDive(720), // #21
    goal: { rotations: { pitch: 90, roll: 720 }, minDrop: 6, minAltitude: 3 }, timeoutMs: 12_000,
    mistakes: [{ id: 'no-spin', steps: tornadoDive(0), fails: true }],
  },
  {
    id: 'look-back', name: 'Look Back', level: 2, kind: 'mixed', sides: null, start: { altitude: 10, speed: 6 }, venue: 'dome', steps: lookBack(130), // #25
    goal: { rotations: { pitch: -130 }, exitHeading: 'same', maxLoss: 4 }, timeoutMs: 10_000,
    mistakes: [{ id: 'short', steps: lookBack(80), fails: true }],
  },
  {
    id: 'flippy-floppy', name: 'Flippy Floppy', level: 2, kind: 'mixed', sides: null, start: { altitude: 15, speed: 0 }, venue: 'dome', steps: flippyFloppy(300), // #45
    goal: { rotations: { pitch: -180 }, inverted: { ms: 200 }, swings: 3, maxDrift: 6, maxLoss: 5 }, timeoutMs: 12_000,
    mistakes: [{ id: 'no-pause', steps: flippyFloppy(0), fails: true }],
  },
  {
    id: 'cali-slide', name: 'Cali Slide', level: 2, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 6, speed: 8 }, venue: 'dome', steps: caliSlide(0), // #50
    goal: { rotations: { yaw: 90 }, maxLateral: 2, maxLoss: 1.5 }, timeoutMs: 8000,
    mistakes: [{ id: 'banked-turn', steps: caliSlide(0.6), fails: true }],
  },
  // ── Level 3
  {
    id: 'throw-back', name: 'Throw Back', level: 3, kind: 'mixed', sides: null, start: { altitude: 8, speed: 8 }, venue: 'dome', steps: throwBack(0.9), // #66
    goal: { rotations: { pitch: -100 }, backSpeed: 2, minGain: 1 }, timeoutMs: 10_000,
    mistakes: [{ id: 'no-punch', steps: throwBack(0.2), fails: true }],
  },
  {
    id: 'reverse-power-loop', name: 'Reverse Power Loop', level: 3, kind: 'mixed', sides: null, start: { altitude: 15, speed: -6 }, venue: 'dome', // #70
    steps: [settle, rot('pitch', 1, 360, loop, undefined, 0.5), level],
    goal: { rotations: { pitch: 360 }, minGain: 3, maxLoss: 2, exitHeading: 'same' }, timeoutMs: 10_000,
    mistakes: [{ id: 'flat-throttle', steps: [settle, rot('pitch', 1, 360, 0.6, undefined, 0.5), level], fails: true }],
  },
  {
    id: 'sideways-power-loop', name: 'Sideways Power Loop', level: 3, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 15, speed: 7 }, venue: 'dome', steps: sideLoop(0.25), // #23
    goal: { rotations: { pitch: -360, roll: 60 }, minGain: 2, maxLoss: 3 }, timeoutMs: 10_000,
    mistakes: [{ id: 'straight-loop', steps: sideLoop(0), fails: true }],
  },
  {
    id: 'corkscrew', name: 'Corkscrew', level: 3, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 10, speed: 6 }, venue: 'dome', steps: corkscrew(0.35), // #72
    goal: { rotations: { roll: 360, yaw: 60 }, maxLoss: 3 }, timeoutMs: 10_000,
    mistakes: [{ id: 'pure-roll', steps: corkscrew(0), fails: true }],
  },
  {
    id: 'wacky-roll', name: 'Wacky Roll', level: 3, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 8, speed: 6 }, venue: 'dome', steps: wackyRoll(0.6), // #16
    goal: { rotations: { roll: 360, yaw: 90 }, minGain: 2 }, timeoutMs: 10_000,
    mistakes: [{ id: 'pure-roll', steps: wackyRoll(0), fails: true }],
  },
  {
    id: 'sideways-rewind', name: 'Sideways Rewind', level: 3, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 8, speed: 0, sideSpeed: 7 }, venue: 'dome', steps: sidewaysRewind(0.6), // #48–#49
    goal: { rotations: { roll: -50 }, backSpeed: 3, maxLateral: 2, maxLoss: 2 }, timeoutMs: 10_000,
    mistakes: [{ id: 'no-punch', steps: sidewaysRewind(0.15), fails: true }],
  },
  {
    id: 'shove-it', name: 'Shove-It', level: 3, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 6, speed: 5 }, venue: 'dome', steps: shoveIt(360), // #9–#10
    goal: { rotations: { yaw: 360 }, minGain: 1, maxLoss: 3 }, timeoutMs: 10_000,
    mistakes: [{ id: 'half', steps: shoveIt(180), fails: true }],
  },
  {
    id: 'butter-knife', name: 'Butter Knife', level: 3, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 1.5, speed: 8 }, venue: 'dome', steps: butterKnife(150), // #57
    goal: { rotations: { roll: KE }, bankHold: { deg: 75, ms: 400 }, maxHeight: 3, minAltitude: 0.3, maxLateral: 3 }, timeoutMs: 8000,
    mistakes: [{ id: 'no-pop', steps: butterKnife(0), fails: true }], // no climb first: the drop on edge takes it into the ground
  },
  // ── Level 4
  {
    id: 'rodeo-flip', name: 'Rodeo Flip', level: 4, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 10, speed: 4 }, venue: 'dome', steps: diagonal('pitch', -1, 'roll', 1), // #73–#74
    goal: { rotations: { pitch: -DIAG, roll: DIAG }, maxLoss: 4 }, timeoutMs: 10_000,
    mistakes: [{ id: 'pitch-only', steps: diagonal('pitch', -1, 'roll', 0), fails: true }],
  },
  {
    id: 'hurricane-flip', name: 'Hurricane Flip', level: 4, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 10, speed: 4 }, venue: 'dome', steps: diagonal('roll', 1, 'yaw', 1), // #77–#78
    goal: { rotations: { roll: DIAG, yaw: 120 }, maxLoss: 4 }, timeoutMs: 10_000,
    mistakes: [{ id: 'roll-only', steps: diagonal('roll', 1, 'yaw', 0), fails: true }],
  },
  {
    id: 'makita-flip', name: 'Makita Flip', level: 4, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 10, speed: 4 }, venue: 'dome', steps: diagonal('pitch', -1, 'yaw', 1), // #79–#80
    goal: { rotations: { pitch: -DIAG, yaw: 120 }, maxLoss: 4 }, timeoutMs: 10_000,
    mistakes: [{ id: 'pitch-only', steps: diagonal('pitch', -1, 'yaw', 0), fails: true }],
  },
  {
    id: 'laser-flip', name: 'Laser Flip', level: 4, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 10, speed: 4 }, venue: 'dome', steps: diagonal('roll', 1, 'yaw', -1, 360), // #81–#82
    goal: { rotations: { roll: 360, yaw: -180 }, maxLoss: 5 }, timeoutMs: 10_000,
    mistakes: [{ id: 'same-way', steps: diagonal('roll', 1, 'yaw', 1, 360), fails: true }], // yaw the same way as the roll: a hurricane
  },
  {
    id: 'vanny-roll', name: 'Vanny Roll', level: 4, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 10, speed: 5 }, venue: 'dome', steps: diagonal('roll', 1, 'yaw', 0.5, 360), // #64
    goal: { rotations: { roll: 360, yaw: 90 }, maxLoss: 4 }, timeoutMs: 10_000,
    mistakes: [{ id: 'pure-roll', steps: diagonal('roll', 1, 'yaw', 0, 360), fails: true }],
  },
  {
    id: 'sick-flip', name: 'Sick Flip', level: 4, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 10, speed: 4 }, venue: 'dome', // #75
    steps: [settle, punch(300, 0.9), rot('yaw', 1, 360, 0.1, { roll: -0.6, pitch: -0.4 }), level],
    goal: { rotations: { yaw: 300, roll: -90 }, maxLoss: 5 }, timeoutMs: 10_000,
    mistakes: [{ id: 'yaw-only', steps: [settle, punch(300, 0.9), rot('yaw', 1, 360, 0.1), level], fails: true }],
  },
  {
    id: 'juicy-flick', name: 'Juicy Flick', level: 4, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 10, speed: 6 }, venue: 'dome', steps: juicyFlick(0.6), // #65
    goal: { rotations: { pitch: -180, yaw: 60 }, exitHeading: 'same', maxLoss: 5 }, timeoutMs: 10_000,
    mistakes: [{ id: 'no-flick', steps: juicyFlick(0), fails: true }],
  },
  {
    id: 'inverted-yaw-spin', name: 'Inverted Yaw Spin', level: 4, kind: 'rotation', sides: ['right', 'left'], start: { altitude: 15, speed: 3 }, venue: 'dome', steps: invertedYawSpin(360), // #85–#86
    goal: { rotations: { roll: 360, yaw: 360 }, inverted: { ms: 300 }, maxLoss: 8 }, timeoutMs: 10_000,
    mistakes: [{ id: 'half-spin', steps: invertedYawSpin(180), fails: true }],
  },
  {
    id: 'matty-flip', name: 'Matty Flip', level: 4, kind: 'mixed', sides: null, start: { altitude: 10, speed: 6 }, venue: 'dome', steps: matty(1, 0, 500), // #63
    goal: { rotations: { pitch: -360 }, inverted: { ms: 300 }, maxLoss: 6 }, timeoutMs: 10_000,
    mistakes: [{ id: 'no-hang', steps: matty(1, 0, 0), fails: true }],
  },
  {
    id: 'double-flip-matty', name: 'Double Flip Matty', level: 4, kind: 'mixed', sides: null, start: { altitude: 12, speed: 6 }, venue: 'dome', steps: matty(2, 0, 400), // #83
    goal: { rotations: { pitch: -720 }, inverted: { ms: 250 }, maxLoss: 8 }, timeoutMs: 12_000,
    mistakes: [{ id: 'single', steps: matty(1, 0, 400), fails: true }],
  },
  {
    id: 'roll-matty', name: 'Roll Matty Flip', level: 4, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 12, speed: 6 }, venue: 'dome', steps: matty(1, 360, 200), // #84
    goal: { rotations: { pitch: -360, roll: 360 }, maxLoss: 8 }, timeoutMs: 12_000,
    mistakes: [{ id: 'no-roll', steps: matty(1, 0, 200), fails: true }],
  },
  {
    id: 'knife-edge-roll', name: 'Knife Edge Roll', level: 4, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 10, speed: 8 }, venue: 'dome', steps: knifeEdgeRoll(true), // #58
    goal: { rotations: { roll: KE + 360 }, bankHold: { deg: 75, ms: 200 }, maxLateral: 4, maxLoss: 6 }, timeoutMs: 10_000,
    mistakes: [{ id: 'no-stop', steps: knifeEdgeRoll(false), fails: true }],
  },
  {
    id: 'tidwell-flip', name: 'Tidwell Flip', level: 4, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 10, speed: 8 }, venue: 'dome', steps: tidwell(true), // #59
    goal: { rotations: { roll: KE, pitch: -360 }, bankHold: { deg: 75, ms: 150 }, maxLoss: 6 }, timeoutMs: 10_000,
    mistakes: [{ id: 'not-on-edge', steps: tidwell(false), fails: true }], // flipped flat: a plain back flip
  },
  {
    id: 'knife-edge-back-flip', name: 'Knife Edge Back Flip', level: 4, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 10, speed: 8 }, venue: 'dome', steps: knifeEdgeBackFlip(0.9), // #60
    goal: { rotations: { roll: KE, pitch: -360 }, bankHold: { deg: 75, ms: 300 }, maxLoss: 3 }, timeoutMs: 10_000,
    mistakes: [{ id: 'no-punch', steps: knifeEdgeBackFlip(0.2), fails: true }],
  },
  // ── Level 5
  {
    id: 'inverted-yaw-spin-tic-toc', name: 'Inverted Yaw Spin Tic-Toc', level: 5, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 12, speed: 0 }, venue: 'dome', // #87
    steps: invertedTicToc(1),
    goal: { rotations: { roll: 360, yaw: 180 }, inverted: { ms: 250, minTilt: 120 }, swings: 3, maxLoss: 10 }, timeoutMs: 15_000,
    mistakes: [{ id: 'no-yaw', steps: invertedTicToc(0), fails: true }], // swings without the spin: an inverted tic-toc only
  },
  {
    id: 'trippy-spin', name: 'Trippy Spin', level: 5, kind: 'mixed', sides: ['right', 'left'], start: trippyStart, venue: 'grass', // #89
    steps: [orbit(2), level],
    goal: { rotations: {}, orbit: trippyGoal(), maxLoss: 3 }, timeoutMs: 15_000,
    mistakes: [{ id: 'low-tilt', steps: [orbit(2, 1, 40), level], fails: true }], // barely tilted: a slow orbit, no upside-down view
  },
  {
    id: 'trippy-spin-direction-change', name: 'Trippy Spin Direction Change', level: 5, kind: 'mixed', sides: ['right', 'left'], start: trippyStart, venue: 'grass', // #90
    steps: [orbit(1), orbit(1, -1), level],
    goal: { rotations: {}, orbit: trippyGoal({ laps: 1, bothWays: true, share: 0.6 }), maxLoss: 3 }, timeoutMs: 15_000,
    mistakes: [{ id: 'one-way', steps: [orbit(2), level], fails: true }],
  },
  {
    id: 'trippy-spin-front-flip', name: 'Trippy Spin Front Flip', level: 5, kind: 'mixed', sides: ['right', 'left'], start: trippyStart, venue: 'grass', // #91
    steps: trippyFlip(1, true),
    goal: { rotations: { pitch: 360 }, orbit: trippyGoal({ share: 0.6 }), maxLoss: 3 }, timeoutMs: 15_000,
    mistakes: [{ id: 'lost-orbit', steps: trippyFlip(1, false), fails: true }], // does not lock back onto the circle after the flip
  },
  {
    id: 'trippy-spin-back-flip', name: 'Trippy Spin Back Flip', level: 5, kind: 'mixed', sides: ['right', 'left'], start: trippyStart, venue: 'grass', // #92
    steps: trippyFlip(-1, true),
    goal: { rotations: { pitch: -360 }, orbit: trippyGoal({ share: 0.6 }), maxLoss: 3 }, timeoutMs: 15_000,
    mistakes: [{ id: 'lost-orbit', steps: trippyFlip(-1, false), fails: true }],
  },
  {
    id: 'rubik-s-cube', name: "Rubik's Cube", level: 5, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 12, speed: 3 }, venue: 'dome', steps: rubik(true), // #76
    goal: { rotations: { pitch: -90, yaw: 90, roll: 90 }, maxLoss: 6 }, timeoutMs: 10_000,
    mistakes: [{ id: 'two-axes', steps: rubik(false), fails: true }],
  },
  {
    id: 'double-flip-inverted-yaw-spin', name: 'Double Flip Inverted Yaw Spin', level: 5, kind: 'mixed', sides: ['right', 'left'], start: { altitude: 20, speed: 3 }, venue: 'dome', // #88
    steps: invertedYawSpin(360, 540),
    goal: { rotations: { pitch: -720, yaw: 360 }, inverted: { ms: 300 }, maxLoss: 12 }, timeoutMs: 12_000,
    mistakes: [{ id: 'no-spin', steps: invertedYawSpin(90, 540), fails: true }],
  },
];
