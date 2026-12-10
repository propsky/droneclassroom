import raw from './videos.json';

/**
 * Example videos per skill, edited in videos.json (skill id → list of { label, url }). The tests
 * check that every id is a skill in the catalogue and every url is https.
 */
export interface ExampleVideo { label: string; url: string }

function read(data: Record<string, unknown>): Record<string, readonly ExampleVideo[]> {
  const out: Record<string, readonly ExampleVideo[]> = {};
  for (const [id, list] of Object.entries(data)) {
    if (id.startsWith('_')) continue; // notes
    if (!Array.isArray(list)) throw new Error(`videos.json: "${id}" must be a list of { label, url }`);
    out[id] = list.map((v, i) => {
      const { label, url } = (v ?? {}) as Partial<ExampleVideo>;
      if (typeof label !== 'string' || typeof url !== 'string') throw new Error(`videos.json: "${id}"[${i}] needs a label and a url`);
      return { label, url };
    });
  }
  return out;
}

export const VIDEOS = read(raw as Record<string, unknown>);
export const videosOf = (skillId: string): readonly ExampleVideo[] => VIDEOS[skillId] ?? [];
