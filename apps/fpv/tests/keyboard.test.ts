import { describe, expect, it } from 'vitest';
import { ArmGate } from '../src/input/arm-gate';
import { KeyboardSticks } from '../src/input/keyboard';

const tick = (k: KeyboardSticks, from: number, ms: number) => {
  let f = k.frame(from);
  for (let t = from + 10; t <= from + ms; t += 10) f = k.frame(t);
  return f;
};

describe('keyboard fallback', () => {
  it('W raises the throttle and it stays when the key is released; S lowers it', () => {
    const k = new KeyboardSticks();
    k.keyDown('KeyW');
    expect(tick(k, 0, 1000).throttle).toBeCloseTo(0.5, 1);
    k.keyUp('KeyW');
    expect(tick(k, 1000, 500).throttle).toBeCloseTo(0.5, 1);
    k.keyDown('KeyS');
    expect(tick(k, 1500, 2000).throttle).toBe(0);
  });

  it('arrows deflect pitch/roll and spring back; A/D yaw', () => {
    const k = new KeyboardSticks();
    k.keyDown('ArrowDown');
    k.keyDown('KeyD');
    const f = tick(k, 0, 300);
    expect(f.pitch).toBe(-1); // stick back = backflip direction
    expect(f.yaw).toBe(1);
    k.keyUp('ArrowDown');
    expect(tick(k, 300, 200).pitch).toBe(0);
  });

  it('Space toggles arm once per press, and the arm gate still needs low throttle', () => {
    const k = new KeyboardSticks();
    const gate = new ArmGate();
    const ctx = (now: number) => ({ frame: k.frame(now), connected: true, calibrated: true, pageActive: true });
    expect(gate.update(ctx(0)).armed).toBe(false);
    k.keyDown('Space');
    k.keyDown('Space'); // auto-repeat
    expect(gate.update(ctx(10)).armed).toBe(true);
    k.keyUp('Space');
    k.keyDown('Space');
    expect(gate.update(ctx(20)).armed).toBe(false);
  });

  it('CREAFLY: Space arms from zero throttle, even after W was pressed first', () => {
    const k = new KeyboardSticks();
    const gate = new ArmGate();
    const ctx = (frame: ReturnType<KeyboardSticks['frame']>) => ({ frame, connected: true, calibrated: true, pageActive: true });
    k.keyDown('KeyW');
    const up = tick(k, 0, 1000);
    expect(up.throttle).toBeGreaterThan(0.3); // W before arming: throttle stays up
    expect(gate.update(ctx(up)).armed).toBe(false); // the gate sees the switch OFF, as every frame in the app
    k.keyUp('KeyW');
    k.keyDown('Space');
    const f = k.frame(1010);
    expect(f.throttle).toBe(0);
    expect(gate.update(ctx(f)).armed).toBe(true);
    k.keyUp('Space');
    k.keyDown('KeyW');
    expect(tick(k, 1010, 500).throttle).toBeGreaterThan(0.2); // and W raises it again from there
  });

  it('CREAFLY: W pressed right after Space on a slow machine still arms (the arm frame keeps throttle 0)', () => {
    const k = new KeyboardSticks();
    const gate = new ArmGate();
    const ctx = (frame: ReturnType<KeyboardSticks['frame']>) => ({ frame, connected: true, calibrated: true, pageActive: true });
    expect(gate.update(ctx(k.frame(0))).armed).toBe(false);
    k.keyDown('Space');
    k.keyUp('Space');
    k.keyDown('KeyW'); // before the next frame, which comes 250 ms later (≈ 4 fps)
    expect(gate.update(ctx(k.frame(250))).armed).toBe(true);
    expect(gate.update(ctx(k.frame(500))).armed).toBe(true);
    expect(k.frame(750).throttle).toBeGreaterThan(0.1); // W works from the next frame on
  });

  it('losing focus releases keys and disarms', () => {
    const k = new KeyboardSticks();
    k.keyDown('Space');
    k.keyDown('ArrowUp');
    k.releaseAll();
    const f = tick(k, 0, 300);
    expect(f.arm).toBe(false);
    expect(f.pitch).toBe(0);
  });
});
