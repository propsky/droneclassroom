import type { KeyValueStore } from '../input/profile-store';
import { NO_ANALYTICS, type Analytics, type Params } from './events';

/**
 * Statistics run only with the visitor's consent: nothing is loaded or sent before "Allow" (GA4 is
 * loaded then). Off without an ID, on a local machine, or with ?track=0 (remembered as declined).
 */
export const CONSENT_KEY = 'fpv-trainer.analytics';
export type Consent = 'granted' | 'denied';

export interface Where { hostname: string; search: string }
export interface Tracking {
  /** Statistics can run here at all (an ID, not local). */
  readonly enabled: boolean;
  /** The visitor's choice; null = not asked yet. */
  consent(): Consent | null;
  setConsent(c: Consent): void;
  readonly analytics: Analytics;
}

/** `load` starts GA4 and returns its sender plus a way to stop (consent withdrawn). */
export type Loader = (id: string, debug: boolean) => Analytics & { stop(): void };

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;

export function createTracking(id: string | null, storage: KeyValueStore | null, where: Where, load: Loader): Tracking {
  const params = new URLSearchParams(where.search);
  const enabled = !!id && !LOCAL.test(where.hostname);
  const read = (): Consent | null => {
    const v = storage?.getItem(CONSENT_KEY);
    return v === 'granted' || v === 'denied' ? v : null;
  };
  let choice: Consent | null = enabled ? read() : 'denied';
  let sender: (Analytics & { stop(): void }) | null = null;
  const apply = () => {
    if (choice === 'granted' && enabled && !sender) sender = load(id!, params.get('debug_mode') === '1');
    if (choice !== 'granted' && sender) {
      sender.stop();
      sender = null;
    }
  };
  const tracking: Tracking = {
    enabled,
    consent: () => choice,
    setConsent(c) {
      choice = c;
      storage?.setItem(CONSENT_KEY, c);
      apply();
    },
    analytics: { event: (name: string, p?: Params) => (sender ?? NO_ANALYTICS).event(name, p) },
  };
  if (enabled && params.get('track') === '0') tracking.setConsent('denied');
  apply();
  return tracking;
}
