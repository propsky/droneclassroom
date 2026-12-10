/** One entry in the floating sponsor / community window. */
export interface SponsorLink {
  label: string; // shown as-is (names of groups are not translated)
  url: string; // opened in a new tab
}

/**
 * Sponsor and drone-community links (e.g. FlyCat). Empty for now: the window shows a
 * "to be configured" message until entries are added here.
 */
export const SPONSOR_LINKS: readonly SponsorLink[] = [];
