export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function timestamp(): string {
  return new Date().toLocaleTimeString('zh-CN', { hour12: false });
}

export function log(message: string): void {
  console.log(`[${timestamp()}] ${message}`);
}

export function short(text: string, max = 160): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length <= max ? oneLine : `${oneLine.slice(0, max)}…`;
}
