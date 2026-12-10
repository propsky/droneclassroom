import { setLang, t, tOr } from '../i18n/i18n';
import { LEVELS, SKILLS } from './catalog';

/**
 * CREAFLY：給模擬器（V1）選關選單用的招式清單（public/skills.json）。
 * V1 和 V2 是不同的套件（工具鏈不同，不能直接 import），所以由 V2 產生這份清單、V1 讀 /v2/skills.json。
 * 只列能飛的招式；名稱與說明用繁中。tests/skills-manifest.test.ts 檢查檔案與目錄一致。
 */
export interface SkillManifest {
  version: 1;
  levels: { level: number; name: string; skills: { id: string; name: string; desc: string; sides: boolean }[] }[];
}

export function skillManifest(): SkillManifest {
  setLang('zh-TW');
  return {
    version: 1,
    levels: LEVELS.map((level) => ({
      level,
      name: t(`skill.level.${level}`),
      skills: SKILLS.filter((s) => s.level === level && s.skill).map((s) => ({
        id: s.id,
        name: s.skill!.name(),
        desc: s.skill!.description() || tOr(`skill.${s.id}.desc`, ''),
        sides: !!s.sides,
      })),
    })).filter((l) => l.skills.length > 0),
  };
}
