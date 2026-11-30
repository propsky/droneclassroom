/**
 * @vitest-environment happy-dom
 */
import type { TeacherBroadcastPayload } from '@creafly/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { renderDashboard, type DashboardView } from './dashboard';

describe('活動飛行物理卡（大亂鬥／足球）', () => {
  let view: DashboardView | null = null;
  const sent: TeacherBroadcastPayload[] = [];

  afterEach(() => {
    view?.destroy();
    view = null;
    sent.length = 0;
    document.body.innerHTML = '';
  });

  function mount(): DashboardView {
    const root = document.createElement('div');
    document.body.appendChild(root);
    view = renderDashboard(root, {
      info: null,
      levels: null,
      me: null,
      resume: null,
      send: (payload) => {
        sent.push(payload);
        return true;
      },
      sendGame: () => true,
      onChangePassword: async () => {},
      onLogout: () => {},
    });
    return view;
  }

  const sel = (id: string): HTMLSelectElement => document.querySelector<HTMLSelectElement>(`#${id}`)!;

  it('大亂鬥：選了的才送（鎖住），沒選的不寫；全部改回學生自選送 null', () => {
    mount();
    sel('arena-phys-mode').value = 'real';
    sel('arena-phys-altHold').value = 'on';
    sel('arena-phys-wind').value = 'strong';
    document.querySelector<HTMLButtonElement>('#arena-phys-apply')!.click();
    expect(sent[0]).toEqual({
      type: 'activity_physics',
      activity: 'arena',
      policy: { physics: 'real', options: { altHold: true, wind: 'strong' } },
    });
    document.querySelector<HTMLButtonElement>('#arena-phys-clear')!.click();
    expect(sent[1]).toEqual({ type: 'activity_physics', activity: 'arena', policy: null });
  });

  it('足球：可以固定手感；固定簡易物理時細項停用', () => {
    mount();
    sel('soccer-phys-feel').value = 'beginner';
    sel('soccer-phys-mode').value = 'arcade';
    sel('soccer-phys-mode').dispatchEvent(new Event('change'));
    expect(sel('soccer-phys-propWash').disabled).toBe(true);
    document.querySelector<HTMLButtonElement>('#soccer-phys-apply')!.click();
    expect(sent[0]).toEqual({
      type: 'activity_physics',
      activity: 'soccer',
      policy: { physics: 'arcade', soccerFeel: 'beginner' },
    });
  });

  it('伺服器回送 → 表單與狀態文字照伺服器', () => {
    const dash = mount();
    dash.setActivityPhysics('soccer', { physics: 'real', options: { propWash: false }, soccerFeel: 'pro' });
    expect(sel('soccer-phys-mode').value).toBe('real');
    expect(sel('soccer-phys-propWash').value).toBe('off');
    expect(sel('soccer-phys-feel').value).toBe('pro');
    expect(document.querySelector('#soccer-phys-status')!.textContent).toBe('鎖定：真實物理、槳流關、手感專業');
    dash.setActivityPhysics('soccer', null);
    expect(sel('soccer-phys-mode').value).toBe('');
    expect(document.querySelector('#soccer-phys-status')!.textContent).toBe('學生自選');
  });
});
