import { t, type UiKey } from '../i18n/i18n';
import { byId, setText } from './dom';

/**
 * CREAFLY：鍵盤操作時，在外部視角中間寫出下一步（看示範中 → 按 Space 換自己飛；還沒 arm → 按 Space；arm 了但油門 0 → 按住 W）。
 * 原版只在右上說明卡與輸入列寫，學生常找不到；飛起來（油門推上去）就收起來。
 */
export function createCreaflyKeyHint(): (step: 'demo' | 'paused' | 'arm' | 'throttle' | null) => void {
  const root = byId('creafly-key-hint');
  const title = root.querySelector('strong')!;
  const keys = root.querySelector('span')!;
  let shown: string | null | undefined;
  return (step) => {
    if (step === shown) return;
    shown = step;
    root.hidden = step === null;
    if (step === null) return;
    const key: UiKey = step === 'demo' ? 'creafly.hintDemo' : step === 'paused' ? 'creafly.hintPaused' : step === 'arm' ? 'creafly.hintArm' : 'creafly.hintThrottle';
    setText(title, t(key));
    setText(keys, t(step === 'demo' ? 'creafly.hintDemoKeys' : 'creafly.hintKeys'));
  };
}
