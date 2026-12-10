import type { Loader } from './consent';

type Gtag = (...args: unknown[]) => void;

/**
 * Loads GA4 (gtag.js) after consent: no ads, no Google signals; ?debug_mode=1 shows events in
 * DebugView. Blocked or offline loading is reported in the console and statistics stay off.
 */
export const loadGa4: Loader = (id, debug) => {
  const w = window as unknown as { dataLayer: unknown[]; gtag: Gtag };
  w.dataLayer = w.dataLayer ?? [];
  // gtag.js reads the arguments object itself, so this must stay a plain function using `arguments`.
  w.gtag = function gtag() {
    // eslint-disable-next-line prefer-rest-params
    w.dataLayer.push(arguments);
  };
  w.gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
  w.gtag('js', new Date());
  w.gtag('config', id, { allow_google_signals: false, allow_ad_personalization_signals: false, ...(debug && { debug_mode: true }) });
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  script.onerror = () => console.warn('Google Analytics could not load (blocked or offline); statistics are off.');
  document.head.append(script);
  let on = true;
  return {
    event: (name, params) => { if (on) w.gtag('event', name, debug ? { ...params, debug_mode: true } : params); },
    stop: () => {
      on = false;
      w.gtag('consent', 'update', { analytics_storage: 'denied' }); // no more cookies or hits from here on
    },
  };
};
