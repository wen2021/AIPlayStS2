import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const FILE = join(ROOT, 'logs', 'context.jsonl');

/** 记录一次发给模型的完整上下文，供前端「上下文」页查看；写盘失败不影响对局。 */
export function writeContext(messages: unknown): void {
  try {
    mkdirSync(dirname(FILE), { recursive: true });
    appendFileSync(FILE, `${JSON.stringify({ ts: new Date().toISOString(), messages })}\n`, 'utf8');
  } catch {
    /* 忽略 */
  }
}

export function contextFile(): string {
  return FILE;
}
