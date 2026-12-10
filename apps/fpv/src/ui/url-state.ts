/**
 * The address bar mirrors the current setup (language, skill, mode, version, side), so the URL can
 * be copied and shared as it is. Unrelated parameters (layout, input…) are kept.
 */

/** ?start=1: a skill opened from a link starts at once instead of waiting for ▶. */
export const startsAtOnce = (search: string): boolean => new URLSearchParams(search).get('start') === '1';

/** `search` with `changes` applied: a value sets the parameter, null removes it. */
export function withParams(search: string, changes: Readonly<Record<string, string | null>>): string {
  const params = new URLSearchParams(search);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) params.delete(key);
    else params.set(key, value);
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

/** Rewrites the address bar in place (no reload, no new history entry). */
export function syncUrl(changes: Readonly<Record<string, string | null>>): void {
  const search = withParams(location.search, changes);
  if (search !== location.search) history.replaceState(history.state, '', `${location.pathname}${search}${location.hash}`);
}
