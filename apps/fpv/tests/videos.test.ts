import { describe, expect, it } from 'vitest';
import { VIDEOS } from '../src/config/videos';
import { SKILLS } from '../src/skills/catalog';

describe('example videos (videos.json)', () => {
  it('every entry belongs to a skill in the catalogue and links over https', () => {
    const ids = new Set(SKILLS.map((s) => s.id));
    for (const [id, list] of Object.entries(VIDEOS)) {
      expect(ids.has(id), `videos.json: unknown skill id "${id}"`).toBe(true);
      for (const v of list) expect(v.url, id).toMatch(/^https:\/\//);
    }
  });
});
