/**
 * Diagnostics for a problem report, pre-filled into a Google Form: what helps reproduce it (the
 * address bar holds skill, mode, version and side). No personal data, settings or flight records.
 */
export interface Diagnostics {
  url: string;
  version: string;
  lang: string;
  stickMode: string;
  userAgent: string;
  viewport: string;
  errors: readonly string[];
}

const MAX_URL = 1900; // keep pre-filled links short enough for every browser

/** Room for the person's own text first, then the diagnostics under a note. */
export function diagnosticsText(note: string, d: Diagnostics): string {
  return [
    '', '', '──────────', note,
    `URL: ${d.url}`,
    `Version: ${d.version}`,
    `Language: ${d.lang} · Sticks: Mode ${d.stickMode}`,
    `Browser: ${d.userAgent}`,
    `Window: ${d.viewport}`,
    `Recent errors: ${d.errors.length ? '' : 'none'}`,
    ...d.errors.map((e) => `- ${e}`),
  ].join('\n');
}

/** The form with `entry` pre-filled; the text is shortened from the end if the link would be too long. */
export function prefillUrl(form: string, entry: string, text: string): string {
  const link = (v: string) => `${form}?usp=pp_url&${entry}=${encodeURIComponent(v)}`;
  let v = text;
  while (link(v).length > MAX_URL && v.length > 0) v = v.slice(0, Math.floor(v.length * 0.9));
  return link(v === text ? v : `${v}…`);
}
