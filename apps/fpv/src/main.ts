import { startApp } from './app/app';
import { InputController } from './input/input-controller';
import { DUMMY_PROFILE, DummyInputSource } from './input/dummy-source';
import { GamepadInputSource } from './input/gamepad-source';
import { ProfileStore } from './input/profile-store';
import { ScriptedInputSource } from './input/scripted-source';
import { applyStatic, detectLang, getLang, setLang, t } from './i18n/i18n';
import { createAbout } from './ui/about';
import { createSponsor } from './ui/sponsor';
import { byId } from './ui/dom';
import { LANG_KEY } from './ui/lang-control';
import { startsAtOnce, syncUrl } from './ui/url-state';
import { createTracking } from './usage/consent';
import { loadGa4 } from './usage/sender';
import { GA_MEASUREMENT_ID } from './config/usage';
import { createConsentBanner } from './ui/consent-banner';

const dummyMode = () => ['dummy', 'dummy-flight'].includes(new URLSearchParams(location.search).get('input') ?? '');
import './style.css';

// Language first: every panel is built once, in the chosen language.
let storage: Storage | null = null;
let saved: string | null = null;
try {
  storage = localStorage;
  saved = storage.getItem(LANG_KEY);
} catch (error) {
  console.warn('Saved language unavailable (storage blocked); using the browser language.', error);
}
// CREAFLY：教室版沒指定語言時一律繁中（原版依瀏覽器語言、預設英文）
setLang(detectLang(saved, new URLSearchParams(location.search).get('lang'), ['zh-TW']));
applyStatic(document);
syncUrl({ lang: getLang() }); // ?lang=zh → ?lang=zh-TW; a shared link keeps the language
const tracking = createTracking(GA_MEASUREMENT_ID, dummyMode() ? null : storage, location, loadGa4);
const openHelp = createAbout(storage, !startsAtOnce(location.search), tracking); // a link that plays at once is not interrupted
// CREAFLY：問題回報表單是原作者的 Google 表單，教室版不放（null＝右下角「!」只留說明）
createSponsor(openHelp, null);
createConsentBanner(tracking, () => openHelp('about'));

// CREAFLY：左上「回 CREAFLY」。正式站 V2 放在 /v2/，回上一層就是模擬器；開發時模擬器在 5173
const back = document.getElementById('creafly-back') as HTMLAnchorElement | null;
if (back && import.meta.env.DEV) back.href = `${location.protocol}//${location.hostname}:5173/`;

// ?input=dummy / dummy-flight run scripted fake sticks (no hardware) for layout checks only.
const mode = new URLSearchParams(location.search).get('input');
const now = () => performance.now();
const dummy = mode === 'dummy' || mode === 'dummy-flight';
const input = dummy
  ? new InputController(mode === 'dummy' ? new DummyInputSource(now) : new ScriptedInputSource(now), null, DUMMY_PROFILE)
  : new InputController(new GamepadInputSource(), new ProfileStore(localStorage));
byId('dummy-banner').hidden = !dummy;

try {
  startApp(input, dummy ? null : localStorage, tracking.analytics); // dummy mode never touches saved settings
} catch (error) {
  const fatal = byId('fatal');
  fatal.hidden = false;
  fatal.textContent = t('error.startup', { reason: error instanceof Error ? error.message : String(error) });
  throw error;
}
