import { t } from '../i18n/i18n';
import { modelOf } from './device-model';
import { validateProfile, type Profile } from './profile';

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type LoadResult =
  | { status: 'none' }
  | { status: 'ok'; profile: Profile }
  | { status: 'invalid'; reason: string; backupKey: string };

const PREFIX = 'fpv-trainer.profile:';
const LAST_DEVICE_KEY = 'fpv-trainer.last-device';
const INDEX_KEY = 'fpv-trainer.profile-index'; // device ids with a saved profile, oldest first

export const profileKey = (deviceId: string): string => PREFIX + deviceId;

/** Local-only profile persistence keyed by device id. Storage errors propagate to the caller. */
export class ProfileStore {
  constructor(private readonly storage: KeyValueStore) {}

  load(deviceId: string): LoadResult {
    const key = profileKey(deviceId);
    const text = this.storage.getItem(key);
    if (text === null) return { status: 'none' };
    let parsed: unknown;
    let reason: string | null = null;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      reason = t('input.jsonFailed', { reason: error instanceof Error ? error.message : String(error) });
    }
    if (reason === null) {
      const result = validateProfile(parsed);
      if (typeof result !== 'string' && result.deviceId === deviceId) return { status: 'ok', profile: result };
      reason = typeof result === 'string' ? result : `profile belongs to ${result.deviceId}`;
    }
    // Keep the original text so nothing is lost when the user recalibrates.
    const backupKey = `${key}.invalid`;
    this.storage.setItem(backupKey, text);
    return { status: 'invalid', reason, backupKey };
  }

  save(profile: Profile): void {
    const checked = validateProfile(profile);
    if (typeof checked === 'string') throw new Error(t('input.saveRefused', { reason: checked }));
    this.storage.setItem(profileKey(profile.deviceId), JSON.stringify(profile));
    this.storage.setItem(LAST_DEVICE_KEY, profile.deviceId);
    this.setIndex([...this.index().filter((id) => id !== profile.deviceId), profile.deviceId]);
  }

  /** Deletes the saved profile; the device then needs calibration again. */
  remove(deviceId: string): void {
    this.storage.removeItem(profileKey(deviceId));
    this.setIndex(this.index().filter((id) => id !== deviceId));
  }

  /**
   * The most recently saved valid profile of another device of the same USB model (vendor:product), to
   * offer for reuse; null when the id has no model or none is saved. Reads only (no backups written).
   * Profiles saved before the index existed are found through the last-used device.
   */
  sameModel(deviceId: string): Profile | null {
    const model = modelOf(deviceId);
    if (model === null) return null;
    const last = this.lastDevice();
    const ids = [...new Set([...this.index().reverse(), ...(last ? [last] : [])])];
    for (const id of ids) {
      if (id === deviceId || modelOf(id) !== model) continue;
      const text = this.storage.getItem(profileKey(id));
      if (text === null) continue;
      try {
        const p = validateProfile(JSON.parse(text));
        if (typeof p !== 'string' && p.deviceId === id) return p;
      } catch (e) {
        console.warn(`Saved calibration of ${id} is unreadable; not offered for reuse.`, e);
      }
    }
    return null;
  }

  private index(): string[] {
    const text = this.storage.getItem(INDEX_KEY);
    if (text === null) return [];
    try {
      const ids: unknown = JSON.parse(text);
      return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
    } catch (e) {
      console.warn('Calibration index is unreadable; starting a new one.', e);
      return [];
    }
  }

  private setIndex(ids: string[]): void {
    this.storage.setItem(INDEX_KEY, JSON.stringify(ids));
  }

  lastDevice(): string | null {
    return this.storage.getItem(LAST_DEVICE_KEY);
  }
}
