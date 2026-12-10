import { describe, expect, it } from 'vitest';
import saved from '../public/skills.json?raw';
import { skillManifest } from '../src/skills/manifest';
import { FLYABLE } from '../src/skills/catalog';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

describe('CREAFLY 招式清單（V1 選關選單讀的 public/skills.json）', () => {
  it('和目錄一致：每個能飛的招式都在、順序相同（UPDATE_MANIFEST=1 pnpm test 重新產生）', async () => {
    const want = `${JSON.stringify(skillManifest(), null, 2)}\n`;
    if (env['UPDATE_MANIFEST']) {
      const fs = (await import('node:fs' as string)) as { writeFileSync(p: URL, s: string): void };
      fs.writeFileSync(new URL('../public/skills.json', import.meta.url), want);
      return;
    }
    expect(saved).toBe(want);
    const ids = skillManifest().levels.flatMap((l) => l.skills.map((s) => s.id));
    expect(ids).toEqual(FLYABLE.map((s) => s.id));
    expect(ids.length).toBe(63);
  });
});
