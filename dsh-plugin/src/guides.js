/** 复用 AIPlayStS2/guides 下已校对的角色攻略；只允许固定白名单，不接受任意路径。 */

import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_GUIDE_DIR = resolve(PLUGIN_ROOT, '..', 'guides');
export const MAX_GUIDE_CHARS = 40_000;

export const GUIDES = [
  { id: 'ironclad', name: '铁甲战士', character: 'IRONCLAD', file: 'SlayTheSpire2_Ironclad_Guide_v0.114.md' },
  { id: 'silent', name: '静默猎手', character: 'SILENT', file: 'SlayTheSpire2_Silent_Guide_v0.114.md' },
  { id: 'defect', name: '故障机器人', character: 'DEFECT', file: 'SlayTheSpire2_Defect_Guide_v0.114.md' },
  { id: 'regent', name: '摄政', character: 'REGENT', file: 'SlayTheSpire2_Regent_Guide_v0.114.md' },
  { id: 'necrobinder', name: '缚亡者', character: 'NECROBINDER', file: 'SlayTheSpire2_Necrobinder_Guide_v0.114.md' },
  { id: 'fool', name: '愚者', character: 'FOOL', file: 'SlayTheSpire2_Fool_Guide_v0.114.md' },
];

/**
 * @param {string} id
 * @param {string} [guideDir]
 */
export async function readGuide(id, guideDir = DEFAULT_GUIDE_DIR) {
  const guide = GUIDES.find((item) => item.id === id || item.character === id.toUpperCase());
  if (!guide) {
    return {
      ok: false,
      error: `未知攻略 id：${id}`,
      available: GUIDES.map(({ id: guideId, name, character }) => ({ id: guideId, name, character })),
    };
  }
  try {
    const path = join(guideDir, guide.file);
    const text = (await readFile(path, 'utf8')).replace(/^\uFEFF/, '').trim();
    return {
      ok: true,
      id: guide.id,
      name: guide.name,
      character: guide.character,
      chars: text.length,
      truncated: text.length > MAX_GUIDE_CHARS,
      text: text.slice(0, MAX_GUIDE_CHARS),
    };
  } catch (error) {
    return {
      ok: false,
      id: guide.id,
      name: guide.name,
      error: `读取攻略失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/** @param {string} [guideDir] */
export function listGuides(guideDir = DEFAULT_GUIDE_DIR) {
  return {
    guideDir,
    guides: GUIDES.map(({ id, name, character }) => ({ id, name, character })),
    usage: '调用 sts2_guide 并传 id；正文作为当前角色策略参考，不覆盖当前游戏事实。',
  };
}
