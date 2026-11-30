// 老師設定的活動物理（大亂鬥／足球）：鎖物理、鎖細項、鎖足球手感；離開活動回到學生自己的設定。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_REAL_OPTIONS } from '@creafly/shared';
import { flags } from './droneState';
import { setFlightPhysics, setRealOptions } from './physics';
import { RealOptions } from './realOptions';
import { GameSession } from './session';
import { getSoccerFeel, setSoccerFeel, soccerFeelLocked } from '../soccer/flightFeel';

beforeEach(() => {
  flags.physics = 'arcade';
  RealOptions.setUser({ ...DEFAULT_REAL_OPTIONS });
  RealOptions.setActivityPolicy('arena', null);
  RealOptions.setActivityPolicy('soccer', null);
  setSoccerFeel('sim');
});

afterEach(() => {
  for (const s of ['arena', 'soccer-practice', 'soccer-match', 'level'] as const) {
    if (GameSession.active === s) GameSession.exit(s);
  }
});

describe('老師鎖活動物理', () => {
  it('大亂鬥鎖真實物理：場上切不回簡易；離開大亂鬥不再鎖', () => {
    RealOptions.setActivityPolicy('arena', { physics: 'real' });
    expect(RealOptions.forcedPhysics()).toBeNull(); // 還沒進場
    GameSession.enter('arena');
    expect(RealOptions.forcedPhysics()).toBe('real');
    setFlightPhysics('real');
    setFlightPhysics('arcade');
    expect(flags.physics).toBe('real');
    GameSession.exit('arena');
    expect(RealOptions.forcedPhysics()).toBeNull();
    setFlightPhysics('arcade');
    expect(flags.physics).toBe('arcade');
  });

  it('大亂鬥鎖細項：蓋過學生的設定；大亂鬥照樣不墜毀', () => {
    setRealOptions({ ...DEFAULT_REAL_OPTIONS, altHold: false, wind: 'off' });
    RealOptions.setActivityPolicy('arena', { options: { altHold: true, wind: 'strong', crash: true } });
    GameSession.enter('arena');
    const eff = RealOptions.effective();
    expect(eff.altHold).toBe(true);
    expect(eff.wind).toBe('strong');
    expect(eff.crash).toBe(false);
    expect(RealOptions.forcedKeys().sort()).toEqual(['altHold', 'wind']);
    expect(RealOptions.wind()).not.toBeNull();
  });

  it('足球鎖手感與槳流；室內照樣沒風、不定高', () => {
    RealOptions.setActivityPolicy('soccer', { soccerFeel: 'beginner', options: { propWash: false } });
    expect(getSoccerFeel()).toBe('sim');
    GameSession.enter('soccer-practice');
    expect(getSoccerFeel()).toBe('beginner');
    expect(soccerFeelLocked()).toBe(true);
    setSoccerFeel('pro');
    expect(getSoccerFeel()).toBe('beginner');
    const eff = RealOptions.effective();
    expect(eff.propWash).toBe(false);
    expect(eff.wind).toBe('off');
    expect(eff.altHold).toBe(false);
    GameSession.exit('soccer-practice');
    // 學生自己選過的手感還在
    expect(getSoccerFeel()).toBe('pro');
  });

  it('足球對戰也吃同一份設定；格式不對當成學生自選', () => {
    RealOptions.setActivityPolicy('soccer', { physics: 'arcade' });
    GameSession.enter('soccer-match');
    expect(RealOptions.forcedPhysics()).toBe('arcade');
    RealOptions.setActivityPolicy('soccer', { physics: 'warp' });
    expect(RealOptions.forcedPhysics()).toBeNull();
  });
});
