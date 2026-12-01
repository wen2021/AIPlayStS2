import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** 用户注入的全局提示词文件（控制 agent 的主目标）。 */
export const GOAL_FILE = join(ROOT, 'goal.md');
export const MAX_GOAL_CHARS = 4000;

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
