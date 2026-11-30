// 撞擊速度浮字：撞牆、撞障礙、落地夠快時，畫面中間跳「撞擊 3.2 m/s」，1.6 秒淡出。
// 真實物理墜毀時改成紅底大字「墜毀」，停到倒回為止；倒回後提示倒回了幾秒。
// 只聽 core 的事件，不碰物理。
import { bus, toast } from '../core/events';
import { ImpactText } from './impactLabel';

const SHOW_MS = 1600;

export function initImpactPopup(): void {
  const host = document.getElementById('scene-overlay');
  if (!host) return;
  const el = document.createElement('div');
  el.id = 'impact-pop';
  el.className = 'impact-pop';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  host.appendChild(el);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let crashUntil = 0;
  const show = (ms: number): void => {
    // 重新觸發動畫：先拿掉 show、強制排版、再加回
    void el.offsetWidth;
    el.classList.add('show');
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => el.classList.remove('show'), ms);
  };
  bus.on('impact', ({ speed, surface }) => {
    if (performance.now() < crashUntil) return; // 墜毀字卡還在：不要被同一下撞擊蓋掉
    const label = ImpactText.of(speed, surface);
    el.textContent = label.text;
    el.className = `impact-pop tone-${label.tone}`;
    show(SHOW_MS);
  });
  bus.on('crash', ({ speed, surface, freezeSec, backSec }) => {
    const what = surface === 'floor' ? '摔到地上' : '撞上去';
    el.replaceChildren();
    el.append(`💥 墜毀！${what} ${speed.toFixed(1)} m/s`);
    const sub = document.createElement('span');
    sub.className = 'impact-sub';
    sub.textContent = `${freezeSec.toFixed(1)} 秒後倒回 ${Math.round(backSec)} 秒前，接著飛`;
    el.append(sub);
    el.className = 'impact-pop tone-crash';
    crashUntil = performance.now() + freezeSec * 1000;
    show(freezeSec * 1000);
  });
  bus.on('rewind', ({ seconds }) => {
    crashUntil = 0;
    el.classList.remove('show');
    toast(seconds > 0 ? `⏪ 倒回 ${seconds.toFixed(1)} 秒前，接著飛` : '⏪ 回到起飛墊重新起飛', 'success');
  });
}
