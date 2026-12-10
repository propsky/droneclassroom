export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing element #${id}`);
  return found as T;
}

/** Writes text only when it changed, to avoid layout work every frame. */
export function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

type Props = Record<string, string | number | boolean | ((e: Event) => void)>;

/** Tiny element builder: h('button', { onclick: fn, class: 'x' }, 'Label'). */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (typeof value === 'function') el.addEventListener(key.replace(/^on/, ''), value);
    else if (key === 'class') el.className = String(value);
    else if (typeof value === 'boolean') {
      if (value) el.setAttribute(key, '');
    } else el.setAttribute(key, String(value));
  }
  el.append(...children);
  return el;
}

export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Runs a UI action; a failure is shown to the user (and logged), never dropped. */
export function guarded(report: (msg: string) => void, action: () => void): () => void {
  return () => {
    try {
      action();
    } catch (e) {
      console.error(e);
      report(errorText(e));
    }
  };
}

/** Keys typed into a form field are not shortcuts. */
export const isTyping = (e: KeyboardEvent): boolean =>
  e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
