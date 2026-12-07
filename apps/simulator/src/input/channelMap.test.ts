import { describe, expect, it } from 'vitest';
import { GamepadConfigStore, CalibrationWizard } from './calibration';
import { ChannelPanel } from './channelMap';
import type { PadSnapshot } from './calibration';
import { normalizeGamepadAxis } from './padMath';

function pad(axes: number[], buttons: boolean[] = [false, false, false, false]): PadSnapshot {
  return { connected: true, axes, buttons };
}

function open(): ChannelPanel {
  const panel = new ChannelPanel();
  panel.load(GamepadConfigStore.fresh());
  panel.start();
  panel.sample(pad([0, 0, 0, 0]));
  return panel;
}

describe('ChannelPanel 指定', () => {
  it('指定後推一下軸就寫入，門檻與校正精靈相同', () => {
    expect(ChannelPanel.changeThreshold(1)).toBe(CalibrationWizard.changeThreshold(1));
    expect(ChannelPanel.changeThreshold(0)).toBeCloseTo(0.12);
    const panel = open();
    panel.listen('throttle');
    panel.sample(pad([0.05, 0, 0, 0]));
    expect(panel.toConfig(GamepadConfigStore.fresh()).axes.throttle).toBe(1);
    panel.sample(pad([0.8, 0, 0, 0]));
    const config = panel.toConfig(GamepadConfigStore.fresh());
    expect(config.axes.throttle).toBe(0);
    expect(config.invertThrottle).toBe(true);
    expect(panel.view(0).rows.find((row) => row.id === 'throttle')?.deviceLabel).toBe('裝置軸 1');
    expect(panel.view(0).rows.find((row) => row.id === 'throttle')?.radioLabel).toBe('CH1');
  });

  it('同一拍同時聽到軸和按鈕；搖桿列採納軸並註記按鈕', () => {
    const panel = open();
    panel.listen('yaw');
    panel.sample(pad([0.7, 0, 0, 0], [true, false, false, false]));
    const config = panel.toConfig(GamepadConfigStore.fresh());
    expect(config.axes.yaw).toBe(0);
    expect(panel.view(0).status).toContain('按鈕 0');
  });

  it('只按按鈕不會把油門寫成按鈕', () => {
    const panel = open();
    panel.listen('throttle');
    panel.sample(pad([0, 0, 0, 0], [false, true, false, false]));
    expect(panel.toConfig(GamepadConfigStore.fresh()).axes.throttle).toBe(1);
    expect(panel.view(0).status).toContain('按鈕 1');
    expect(panel.view(0).listening).toBe('throttle');
  });

  it('解鎖可指定也可清除，不改四軸與起飛鍵', () => {
    const panel = open();
    const before = GamepadConfigStore.fresh();
    panel.listen('arm');
    panel.sample(pad([0, 0, 0, 0], [true, false, false, false]));
    expect(panel.toConfig(before).arm).toEqual({ kind: 'button', index: 0, invert: false });
    expect(panel.toConfig(before).axes).toEqual(before.axes);
    expect(panel.toConfig(before).buttonMap).toEqual(before.buttonMap);
    panel.clearArm();
    expect(panel.toConfig(before).arm).toBeNull();
  });

  it('缺少的軸不補 0', () => {
    const panel = open();
    panel.setDetail('pro');
    panel.sample(pad([0.2, -0.4], [false]));
    const view = panel.view(0);
    expect(view.rawAxes.map((axis) => axis.raw)).toEqual([0.2, -0.4]);
    expect(view.missingAxesNote).toContain('2 軸');
    expect(view.missingAxesNote).toContain('沒有把缺少的軸補成 0');
    expect(view.rows.map((row) => row.id)).toContain('takeoff');
  });

  it('精簡模式只多列選用的暫停，不列起飛等其他開關', () => {
    const panel = open();
    expect(panel.view(0).detail).toBe('simple');
    expect(panel.view(0).rows.map((row) => row.id)).toEqual(['throttle', 'yaw', 'pitch', 'roll', 'arm', 'pause']);
  });
});

describe('ChannelPanel 反向與預設', () => {
  it('反向切換既有的反轉旗標，不改軸編號', () => {
    const panel = open();
    const base = GamepadConfigStore.fresh();
    expect(panel.toConfig(base).invertThrottle).toBe(false);
    panel.toggleReverse('throttle');
    expect(panel.toConfig(base).invertThrottle).toBe(true);
    expect(panel.toConfig(base).axes).toEqual(base.axes);
    panel.toggleReverse('throttle');
    expect(panel.toConfig(base).invertThrottle).toBe(false);
    panel.toggleReverse('yaw');
    panel.toggleReverse('pitch');
    panel.toggleReverse('roll');
    const config = panel.toConfig(base);
    expect(config.invertYaw).toBe(true);
    expect(config.invertPitch).toBe(true);
    expect(config.invertRoll).toBe(true);
  });

  it('Mode 2 套用只寫入猜測，死區維持預設', () => {
    const panel = open();
    panel.setDeadzone(0.2);
    panel.applyMode2();
    const config = panel.toConfig(GamepadConfigStore.fresh());
    expect(config.axes).toEqual({ throttle: 1, pitch: 3, yaw: 0, roll: 2 });
    expect(config.buttonMap).toEqual({ takeoff: 0, land: 1, reset: 2 });
    expect(config.arm).toBeNull();
    expect(config.deadzone).toBe(0.2);
    expect(config.invertThrottle).toBe(false);
  });

  it('逐步指定依序前進，時間不會自己採納', () => {
    const panel = open();
    panel.startGuide();
    expect(panel.view(0).listening).toBe('throttle');
    panel.sample(pad([0, 0, 0, 0]));
    expect(panel.view(0).listening).toBe('throttle');
    panel.sample(pad([0, 0, 0.8, 0]));
    expect(panel.toConfig(GamepadConfigStore.fresh()).axes.throttle).toBe(2);
    expect(panel.view(0).listening).toBe('yaw');
  });
});

describe('ChannelPanel 量行程', () => {
  /** 用存好的 config 算飛行讀到的值（和 gamepad.ts 同一條路） */
  function flightValue(config: ReturnType<ChannelPanel['toConfig']>, index: number, raw: number): number {
    return normalizeGamepadAxis(raw, config.center[index] ?? 0, config.range[index] ?? 1, 0, {
      below: config.spanBelow?.[index],
      above: config.spanAbove?.[index],
    });
  }

  it('不回中的油門停在最低時按「量行程」：中心改用中間，拉到底仍能全速下降', () => {
    const panel = open();
    // 遙控器油門在裝置軸 1，最低 = +1（數值往上變小），按下時停在最低
    panel.sample(pad([0, 1, 0, 0]));
    panel.beginEndpoints('throttle');
    for (const v of [1, 0.4, -0.3, -1, -0.5, 1]) panel.sample(pad([0, v, 0, 0]));
    panel.finishEndpoints();
    const config = panel.toConfig(GamepadConfigStore.fresh());
    expect(config.center[1]).toBeCloseTo(0);
    expect(flightValue(config, 1, 0)).toBeCloseTo(0); // 中間 = 定高
    expect(flightValue(config, 1, 1)).toBeCloseTo(1); // 最低 = 全速下降
    expect(flightValue(config, 1, -1)).toBeCloseTo(-1); // 最高 = 全速上升
    expect(panel.view(0).status).toContain('中間');
  });

  it('會回中的搖桿在中間按「量行程」：中心照舊，兩側分開算', () => {
    const panel = open();
    // 俯仰在裝置軸 3，靜止 0.1（中心偏一點），往下只到 -0.8、往上到 1.0
    panel.sample(pad([0, 0, 0, 0.1]));
    panel.beginEndpoints('pitch');
    for (const v of [0.1, 1, 0.1, -0.8, 0.1]) panel.sample(pad([0, 0, 0, v]));
    panel.finishEndpoints();
    const config = panel.toConfig(GamepadConfigStore.fresh());
    expect(config.center[3]).toBeCloseTo(0.1);
    expect(config.spanBelow?.[3]).toBeCloseTo(0.9);
    expect(config.spanAbove?.[3]).toBeCloseTo(0.9);
    expect(flightValue(config, 3, -0.8)).toBeCloseTo(-1); // 短的那側推到底也是 -1
    expect(flightValue(config, 3, 1)).toBeCloseTo(1);
    expect(panel.view(0).status).not.toContain('中間');
  });

  it('沒量過的軸不寫兩側行程，飛行照舊用對稱 range', () => {
    const panel = open();
    const config = panel.toConfig(GamepadConfigStore.fresh());
    expect(config.spanBelow ?? []).toEqual([]);
    expect(config.spanAbove ?? []).toEqual([]);
    expect(flightValue(config, 1, 0.5)).toBeCloseTo(0.5);
  });

  it('只量一根軸時，其他軸的兩側行程留 0（= 沒量過）', () => {
    const panel = open();
    panel.sample(pad([0, 0, 0, 0]));
    panel.beginEndpoints('yaw'); // 裝置軸 0
    for (const v of [0, 1, -1, 0]) panel.sample(pad([v, 0, 0, 0]));
    panel.finishEndpoints();
    const config = panel.toConfig(GamepadConfigStore.fresh());
    expect(config.spanBelow?.[0]).toBeCloseTo(1);
    expect(config.spanBelow?.[1] ?? 0).toBe(0);
    expect(flightValue(config, 1, 0.5)).toBeCloseTo(0.5);
  });

  it('載入舊設定再存回，兩側行程原樣保留', () => {
    const saved = { ...GamepadConfigStore.fresh(), spanBelow: [0, 0, 0, 0.9], spanAbove: [0, 0, 0, 0.8] };
    const panel = new ChannelPanel();
    panel.load(saved);
    panel.start();
    const config = panel.toConfig(saved);
    expect(config.spanBelow).toEqual([0, 0, 0, 0.9]);
    expect(config.spanAbove).toEqual([0, 0, 0, 0.8]);
  });
});

describe('ChannelPanel 暫停開關（B4）', () => {
  // 遙控器：0–3 是搖桿，4–7 是開關（EdgeTX 預設 8 軸）
  const rest = [0, 0, 0, 0, -1, -1, -1, -1];
  const radio = (patch: Record<number, number> = {}, buttons: boolean[] = new Array(16).fill(false)): PadSnapshot => {
    const axes = rest.slice();
    for (const [i, v] of Object.entries(patch)) axes[Number(i)] = v;
    return pad(axes, buttons);
  };
  const openRadio = (): ChannelPanel => {
    const panel = new ChannelPanel();
    panel.load(GamepadConfigStore.fresh());
    panel.start();
    panel.sample(radio());
    return panel;
  };
  const pressed = (index: number): boolean[] => {
    const b = new Array<boolean>(16).fill(false);
    b[index] = true;
    return b;
  };

  it('撥開關：記下門檻（兩個位置中間）和哪一邊是暫停，存進設定', () => {
    const panel = openRadio();
    panel.listen('pause');
    expect(panel.view(0).status).toContain('撥過去＝暫停');
    panel.sample(radio({ 5: 1 }));
    const config = panel.toConfig(GamepadConfigStore.fresh());
    expect(config.pause).toEqual({ kind: 'axis', index: 5, at: 0, above: true });
    // 其他設定不動
    expect(config.axes).toEqual(GamepadConfigStore.fresh().axes);
    expect(config.buttonMap).toEqual(GamepadConfigStore.fresh().buttonMap);
    const row = panel.view(0).rows.find((r) => r.id === 'pause');
    expect(row?.deviceLabel).toBe('裝置軸 6');
    expect(row?.radioLabel).toBe('CH6');
    expect(row?.bar).toBe(100);
    expect(row?.hint).toBe('撥過去暫停');
    expect(row?.optional).toBe(true);
    expect(row?.canReverse).toBe(true);
    panel.sample(radio());
    expect(panel.view(0).rows.find((r) => r.id === 'pause')?.bar).toBe(0);
  });

  it('三段開關撥到中間：門檻在上段和中段之間', () => {
    const panel = openRadio();
    panel.listen('pause');
    panel.sample(radio({ 6: 0 }));
    expect(panel.toConfig(GamepadConfigStore.fresh()).pause).toEqual({ kind: 'axis', index: 6, at: -0.5, above: true });
  });

  it('推搖桿不會被當成暫停，會提示改撥開關', () => {
    const panel = openRadio();
    panel.listen('pause');
    panel.sample(radio({ 1: -0.9 }));
    expect(panel.view(0).listening).toBe('pause');
    expect(panel.view(0).status).toContain('是油門');
    expect(panel.toConfig(GamepadConfigStore.fresh()).pause).toBeUndefined();
    // 接著撥開關仍然收得到
    panel.sample(radio({ 1: -0.9, 4: 1 }));
    expect(panel.toConfig(GamepadConfigStore.fresh()).pause).toMatchObject({ kind: 'axis', index: 4 });
  });

  it('按鈕：沒被佔用就收；起飛、START、選單鍵不收並說明原因', () => {
    const panel = openRadio();
    panel.listen('pause');
    panel.sample(radio({}, pressed(0)));
    expect(panel.view(0).status).toContain('已經是起飛');
    expect(panel.view(0).listening).toBe('pause');
    panel.sample(radio());
    panel.sample(radio({}, pressed(9)));
    expect(panel.view(0).status).toContain('START');
    panel.sample(radio());
    panel.sample(radio({}, pressed(3)));
    expect(panel.view(0).status).toContain('關卡選單');
    panel.sample(radio());
    // 放開剛才那顆不算一次動作
    expect(panel.view(0).listening).toBe('pause');
    // 被拒的按鈕還按著時，同一次取樣放開它、按下另一顆：收新按下那顆
    panel.sample(radio({}, pressed(1)));
    expect(panel.view(0).status).toContain('已經是降落');
    panel.sample(radio({}, pressed(5)));
    const config = panel.toConfig(GamepadConfigStore.fresh());
    expect(config.pause).toEqual({ kind: 'button', index: 5 });
    expect(config.buttonMap).toEqual({ takeoff: 0, land: 1, reset: 2 });
    const row = panel.view(0).rows.find((r) => r.id === 'pause');
    expect(row?.hint).toBe('按一下切換');
    expect(row?.canReverse).toBe(false);
  });

  it('反向對調暫停那一邊；清除後設定寫 null', () => {
    const panel = openRadio();
    panel.listen('pause');
    panel.sample(radio({ 5: 1 }));
    panel.toggleReverse('pause');
    expect(panel.toConfig(GamepadConfigStore.fresh()).pause).toEqual({ kind: 'axis', index: 5, at: 0, above: false });
    panel.clearRow('pause');
    expect(panel.toConfig(GamepadConfigStore.fresh()).pause).toBeNull();
    expect(panel.view(0).status).toContain('START');
  });

  it('暫停的軸被指定成搖桿、按鈕被指定成降落 → 暫停清掉並說明', () => {
    const panel = openRadio();
    panel.listen('pause');
    panel.sample(radio({ 5: 1 }));
    panel.sample(radio());
    panel.listen('yaw');
    panel.sample(radio({ 5: 1 }));
    expect(panel.toConfig(GamepadConfigStore.fresh()).axes.yaw).toBe(5);
    expect(panel.toConfig(GamepadConfigStore.fresh()).pause).toBeNull();
    expect(panel.view(0).status).toContain('已清除暫停');

    panel.sample(radio());
    panel.listen('pause');
    panel.sample(radio({}, pressed(6)));
    expect(panel.toConfig(GamepadConfigStore.fresh()).pause).toEqual({ kind: 'button', index: 6 });
    panel.sample(radio());
    panel.listen('land');
    panel.sample(radio({}, pressed(6)));
    expect(panel.toConfig(GamepadConfigStore.fresh()).buttonMap.land).toBe(6);
    expect(panel.toConfig(GamepadConfigStore.fresh()).pause).toBeNull();
  });

  it('沒動過暫停列：沿用原本設定（舊存檔沒有這個欄位就不寫）', () => {
    const panel = openRadio();
    expect(panel.toConfig(GamepadConfigStore.fresh()).pause).toBeUndefined();
    const saved = { ...GamepadConfigStore.fresh(), pause: { kind: 'axis' as const, index: 7, at: 0, above: false } };
    const loaded = new ChannelPanel();
    loaded.load(saved);
    loaded.start();
    expect(loaded.toConfig(saved).pause).toEqual(saved.pause);
  });

  it('套用握法預設：暫停在搖桿軸上才清掉，在開關通道就保留', () => {
    const panel = openRadio();
    panel.listen('pause');
    panel.sample(radio({ 5: 1 }));
    panel.applyModePreset(1);
    expect(panel.toConfig(GamepadConfigStore.fresh()).pause).toMatchObject({ index: 5 });

    const onStick = new ChannelPanel();
    onStick.load({ ...GamepadConfigStore.fresh(), pause: { kind: 'axis', index: 3, at: 0, above: true } });
    onStick.start();
    onStick.applyModePreset(2);
    expect(onStick.toConfig(GamepadConfigStore.fresh()).pause).toBeNull();
    expect(onStick.view(0).status).toContain('暫停原本設在搖桿的軸上');
  });
});

describe('ChannelPanel 握法（B6）', () => {
  it('預設 Mode 2：各列提示哪一手、哪個方向；逐步指定也帶提示', () => {
    const panel = open();
    const hints = Object.fromEntries(panel.view(0).rows.map((row) => [row.id, row.hint]));
    expect(hints).toMatchObject({ throttle: '左手上下', yaw: '左手左右', pitch: '右手上下', roll: '右手左右', arm: '' });
    expect(panel.view(0).stickMode).toBe(2);
    panel.startGuide();
    expect(panel.view(0).status).toContain('先推油門（左手上下）');
  });

  it('打開面板時帶入上次的握法：提示跟著換，狀態文字不變', () => {
    const panel = open();
    const idle = panel.view(0).status;
    panel.setStickMode(3, { announce: false });
    expect(panel.view(0).status).toBe(idle);
    expect(panel.view(0).rows.find((row) => row.id === 'throttle')?.hint).toBe('右手上下');
  });

  it('換握法只改提示，不改已指定的軸', () => {
    const panel = open();
    const before = panel.toConfig(GamepadConfigStore.fresh());
    panel.setStickMode(1);
    expect(panel.toConfig(GamepadConfigStore.fresh())).toEqual(before);
    const hints = Object.fromEntries(panel.view(0).rows.map((row) => [row.id, row.hint]));
    expect(hints).toMatchObject({ throttle: '右手上下', yaw: '左手左右', pitch: '左手上下', roll: '右手左右' });
    expect(panel.view(0).status).toContain('Mode 1（日本手）');
    expect(panel.view(0).status).toContain('套用 Mode 1 預設');
    panel.startGuide();
    expect(panel.view(0).status).toContain('先推油門（右手上下）');
    panel.sample(pad([0, 0, 0, -0.9]));
    expect(panel.view(0).status).toContain('換偏航（左手左右）');
  });

  it('套用握法預設：一般手把的軸照握法排', () => {
    const panel = open();
    panel.setDeadzone(0.2);
    panel.applyModePreset(1);
    expect(panel.toConfig(GamepadConfigStore.fresh()).axes).toEqual({ throttle: 3, pitch: 1, yaw: 0, roll: 2 });
    expect(panel.view(0).status).toContain('左手俯仰／偏航，右手油門／橫滾');
    panel.applyModePreset(3);
    expect(panel.toConfig(GamepadConfigStore.fresh()).axes).toEqual({ throttle: 3, pitch: 1, yaw: 2, roll: 0 });
    panel.applyModePreset(2);
    const config = panel.toConfig(GamepadConfigStore.fresh());
    expect(config.axes).toEqual({ throttle: 1, pitch: 3, yaw: 0, roll: 2 });
    expect(config.invertThrottle).toBe(false);
    expect(config.deadzone).toBe(0.2);
  });
});
