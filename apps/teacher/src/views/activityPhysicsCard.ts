// 大亂鬥／足球分頁的「飛行物理」卡：老師固定學生的物理與細項（寫了的鎖住，沒寫 = 學生自選）。
// 按「套用」送 activity_physics 廣播；表單狀態以伺服器回送為準（重整、多裝置同步）。
import {
  describeActivityPolicy,
  normalizeActivityPolicy,
  type ActivityKind,
  type ActivityPhysicsPolicy,
  type RealFlightOptions,
  type TeacherBroadcastPayload,
} from '@creafly/shared';
import { ICONS } from '../icons';

type Tri = '' | 'on' | 'off';

const TRI_OPTIONS = '<option value="">學生自選</option><option value="on">固定開</option><option value="off">固定關</option>';

export class ActivityPhysicsCard {
  /** 卡片 HTML（放在分頁裡） */
  static html(kind: ActivityKind): string {
    const id = (name: string): string => `${kind}-phys-${name}`;
    const tri = (name: string, label: string, hint: string): string => `
      <div class="field">
        <label class="field-label" for="${id(name)}" title="${hint}">${label}</label>
        <select id="${id(name)}" data-phys-opt="${name}">${TRI_OPTIONS}</select>
      </div>`;
    const arenaOnly =
      kind === 'arena'
        ? `${tri('altHold', '定高輔助', '油門桿＝升降速度，放開守住高度')}
          <div class="field">
            <label class="field-label" for="${id('wind')}">風</label>
            <select id="${id('wind')}" data-phys-opt="wind">
              <option value="">學生自選</option>
              <option value="off">固定沒風</option>
              <option value="light">固定微風 2 m/s</option>
              <option value="strong">固定強風 4.5 m/s</option>
            </select>
          </div>`
        : `<div class="field">
            <label class="field-label" for="${id('feel')}">飛行手感</label>
            <select id="${id('feel')}">
              <option value="">學生自選</option>
              <option value="beginner">固定新手 18°</option>
              <option value="sim">固定模擬 30°</option>
              <option value="pro">固定專業 42°</option>
              <option value="angle">固定無定高</option>
            </select>
          </div>`;
    const note =
      kind === 'arena'
        ? '大亂鬥不會墜毀。「真實物理」底下的細項只在真實物理時生效。'
        : '足球在室內沒有風、不套用定高輔助；新手／模擬／專業本身就有定高。細項只在真實物理時生效。';
    return `
      <div class="card" id="${kind}-physics-card">
        <div class="card-head">
          <h2 class="card-title">飛行物理</h2>
          <div class="card-head-tools"><span class="hint" id="${id('status')}">學生自選</span></div>
        </div>
        <div class="card-body">
          <p class="note">固定的項目學生改不了（設定面板會標「鎖」），離開活動回到學生自己的設定。正在場上的學生會立刻套用，晚到的也會補上。</p>
          <div class="ctl-grid">
            <div class="field">
              <label class="field-label" for="${id('mode')}">物理</label>
              <select id="${id('mode')}">
                <option value="">學生自選</option>
                <option value="arcade">固定簡易物理</option>
                <option value="real">固定真實物理</option>
              </select>
            </div>
            ${arenaOnly}
            ${tri('groundEffect', '地面效應', '貼近地面推力變大')}
            ${tri('propWash', '槳流', '往下掉太快會掉推力、機身會抖')}
          </div>
          <p class="hint">${note}</p>
        </div>
        <div class="card-actions">
          <button type="button" class="btn btn-ghost" id="${id('clear')}">${ICONS.lockOpen}全部改回學生自選</button>
          <button type="button" class="btn btn-primary" id="${id('apply')}">${ICONS.lock}套用到${kind === 'arena' ? '大亂鬥' : '足球'}</button>
        </div>
      </div>`;
  }

  /** 從表單讀出設定（沒選的不寫） */
  static read(root: ParentNode, kind: ActivityKind): ActivityPhysicsPolicy | null {
    const q = <T extends Element>(sel: string): T | null => root.querySelector<T>(sel);
    const raw: Record<string, unknown> = {};
    const mode = q<HTMLSelectElement>(`#${kind}-phys-mode`)?.value;
    if (mode) raw.physics = mode;
    const options: Partial<Record<keyof RealFlightOptions, unknown>> = {};
    root.querySelectorAll<HTMLSelectElement>(`#${kind}-physics-card [data-phys-opt]`).forEach((sel) => {
      const key = sel.dataset['physOpt'] as keyof RealFlightOptions;
      const v = sel.value;
      if (!v) return;
      options[key] = key === 'wind' ? v : v === 'on';
    });
    raw.options = options;
    const feel = q<HTMLSelectElement>(`#${kind}-phys-feel`)?.value;
    if (feel) raw.soccerFeel = feel;
    return normalizeActivityPolicy(kind, raw);
  }

  /** 伺服器回送 → 表單與狀態文字 */
  static paint(root: ParentNode, kind: ActivityKind, policy: ActivityPhysicsPolicy | null): void {
    const q = <T extends Element>(sel: string): T | null => root.querySelector<T>(sel);
    const mode = q<HTMLSelectElement>(`#${kind}-phys-mode`);
    if (mode) mode.value = policy?.physics ?? '';
    root.querySelectorAll<HTMLSelectElement>(`#${kind}-physics-card [data-phys-opt]`).forEach((sel) => {
      const key = sel.dataset['physOpt'] as keyof RealFlightOptions;
      const v = policy?.options?.[key];
      sel.value = v === undefined ? '' : typeof v === 'boolean' ? ((v ? 'on' : 'off') as Tri) : v;
    });
    const feel = q<HTMLSelectElement>(`#${kind}-phys-feel`);
    if (feel) feel.value = policy?.soccerFeel ?? '';
    const status = q<HTMLElement>(`#${kind}-phys-status`);
    if (status) {
      status.textContent = describeActivityPolicy(kind, policy);
      status.classList.toggle('is-locked', !!policy);
    }
    ActivityPhysicsCard.syncEnabled(root, kind);
  }

  /** 固定簡易物理時，真實物理的細項沒有作用 → 停用 */
  static syncEnabled(root: ParentNode, kind: ActivityKind): void {
    const arcade = root.querySelector<HTMLSelectElement>(`#${kind}-phys-mode`)?.value === 'arcade';
    root.querySelectorAll<HTMLSelectElement>(`#${kind}-physics-card [data-phys-opt]`).forEach((sel) => {
      sel.disabled = arcade;
    });
  }

  /** 綁按鈕。send 回傳 false = 沒連線 */
  static bind(
    root: ParentNode,
    kind: ActivityKind,
    send: (payload: TeacherBroadcastPayload, okText: string) => void,
  ): void {
    const name = kind === 'arena' ? '大亂鬥' : '足球';
    root.querySelector(`#${kind}-phys-mode`)?.addEventListener('change', () => ActivityPhysicsCard.syncEnabled(root, kind));
    root.querySelector(`#${kind}-phys-apply`)?.addEventListener('click', () => {
      const policy = ActivityPhysicsCard.read(root, kind);
      send({ type: 'activity_physics', activity: kind, policy }, `${name}物理：${describeActivityPolicy(kind, policy)}`);
    });
    root.querySelector(`#${kind}-phys-clear`)?.addEventListener('click', () => {
      send({ type: 'activity_physics', activity: kind, policy: null }, `${name}物理：改回學生自選`);
    });
  }
}
