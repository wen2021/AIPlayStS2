import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** 暂停标记文件：控制台写/删，agent 每轮循环前检查。跨进程、Windows 下也可靠。 */
export const PAUSE_FILE = join(ROOT, 'logs', 'agent.pause');

export function isPaused(): boolean {
  return existsSync(PAUSE_FILE);
}

export function setPaused(paused: boolean): void {
  if (paused) {
    mkdirSync(dirname(PAUSE_FILE), { recursive: true });
    writeFileSync(PAUSE_FILE, new Date().toISOString(), 'utf8');
  } else {
    rmSync(PAUSE_FILE, { force: true });
  }
}
