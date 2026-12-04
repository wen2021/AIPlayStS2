import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** 用户注入的全局提示词文件（控制 agent 的主目标）。 */
export const GOAL_FILE = join(ROOT, 'goal.md');
/** 攻略约 2.4–3.1 万字，需完整容纳；按 JavaScript 字符数计算。 */
export const MAX_GOAL_CHARS = 40000;

/** 攻略目录默认取仓库内 guides/；需要外部模板时用 AGENT_GUIDE_DIR 覆盖。 */
const GUIDE_DIR = process.env.AGENT_GUIDE_DIR ?? join(ROOT, 'guides');

/** 角色攻略模板：只允许读取此白名单内的文件，不接受调用方传路径。 */
const GOAL_GUIDES = [
  { id: 'ironclad', name: '铁甲战士', file: 'SlayTheSpire2_Ironclad_Guide_v0.114.md' },
  { id: 'silent', name: '静默猎手', file: 'SlayTheSpire2_Silent_Guide_v0.114.md' },
  { id: 'defect', name: '故障机器人', file: 'SlayTheSpire2_Defect_Guide_v0.114.md' },
  { id: 'regent', name: '摄政', file: 'SlayTheSpire2_Regent_Guide_v0.114.md' },
  { id: 'necrobinder', name: '缚亡者', file: 'SlayTheSpire2_Necrobinder_Guide_v0.114.md' },
  { id: 'fool', name: '愚者', file: 'SlayTheSpire2_Fool_Guide_v0.114.md' },
] as const;

export function listGoalGuides(): { id: string; name: string }[] {
  return GOAL_GUIDES.map(({ id, name }) => ({ id, name }));
}

/** 把攻略复制为用户提示词；只读取模板，不写回源文件。 */
export function loadGoalGuide(id: string): { id: string; name: string; text: string } {
  const guide = GOAL_GUIDES.find((item) => item.id === id);
  if (!guide) throw new Error('未知的角色攻略');

  const source = readFileSync(join(GUIDE_DIR, guide.file), 'utf8').replace(/^\uFEFF/, '').trim();
  if (source.length > MAX_GOAL_CHARS) {
    throw new Error(`攻略超过提示词上限（${source.length}/${MAX_GOAL_CHARS} 字）`);
  }
  return { id: guide.id, name: guide.name, text: writeGoal(source) };
}

/** 读取全局提示词；文件不存在或读失败时返回空串。 */
export function readGoal(): string {
  try {
    return readFileSync(GOAL_FILE, 'utf8').slice(0, MAX_GOAL_CHARS).trim();
  } catch {
    return '';
  }
}

/** 保存全局提示词（超长截断），返回实际写入的内容。 */
export function writeGoal(text: string): string {
  const value = text.slice(0, MAX_GOAL_CHARS).trim();
  writeFileSync(GOAL_FILE, value, 'utf8');
  return value;
}
