import fs from 'node:fs';
import path from 'node:path';

export const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;

export interface LogFile {
  path: string;
  sessionId: string;
  mtimeMs: number;
  size: number;
}

export function toLocalDateKey(ms: number): string {
  const d = new Date(ms);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Returns null for missing or locked files. */
export function statLogFile(filePath: string, sessionId: string): LogFile | null {
  try {
    const { mtimeMs, size } = fs.statSync(filePath);
    return { path: filePath, sessionId, mtimeMs, size };
  } catch {
    return null;
  }
}

/** Accepts a folder (searched up to 5 levels deep) or a single .jsonl file. */
export function findJsonlFiles(root: string, depth = 0): LogFile[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    const single = depth === 0 && root.endsWith('.jsonl') && statLogFile(root, path.basename(root, '.jsonl'));
    return single ? [single] : [];
  }

  const files: LogFile[] = [];
  for (const entry of entries) {
    const fullPath = path.join(root, entry.name);
    if (entry.isDirectory()) {
      if (depth < 5) files.push(...findJsonlFiles(fullPath, depth + 1));
    } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
      const file = statLogFile(fullPath, path.basename(entry.name, '.jsonl'));
      if (file) files.push(file);
    }
  }
  return files;
}

export function computeSparklineAndBurn(
  events: Array<{ ts: number; total: number }>,
  nowMs: number,
): { sparkline5h: number[]; burnRateTokensPerHour: number; oldestIn5hMs: number | null } {
  const sparkline5h = new Array<number>(10).fill(0);
  const bucketMs = FIVE_HOURS_MS / 10;
  const windowStart = nowMs - FIVE_HOURS_MS;
  let oldestIn5hMs: number | null = null;
  let total5h = 0;

  for (const ev of events) {
    if (ev.ts < windowStart || ev.ts > nowMs + 60_000) continue;
    total5h += ev.total;
    if (oldestIn5hMs === null || ev.ts < oldestIn5hMs) oldestIn5hMs = ev.ts;
    sparkline5h[Math.min(9, Math.floor((ev.ts - windowStart) / bucketMs))] += ev.total;
  }

  // Last 90 minutes when active, otherwise the average since the first turn in the window
  const recentTokens = sparkline5h[7] + sparkline5h[8] + sparkline5h[9];
  let burnRateTokensPerHour = 0;
  if (recentTokens > 0) {
    burnRateTokensPerHour = Math.round(recentTokens / 1.5);
  } else if (oldestIn5hMs !== null) {
    burnRateTokensPerHour = Math.round(total5h / ((nowMs - oldestIn5hMs) / 3_600_000));
  }

  return { sparkline5h, burnRateTokensPerHour, oldestIn5hMs };
}
