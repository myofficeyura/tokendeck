import fs from 'node:fs';
import path from 'node:path';
import type { DailyActivity } from '../../shared/types.js';

export const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;
export const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
export const EIGHT_DAYS_MS = 8 * 24 * 60 * 60 * 1000;

export function toLocalDateKey(ms: number): string {
  const d = new Date(ms);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function createEmptyDaily7d(nowMs: number): DailyActivity[] {
  const days: DailyActivity[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(nowMs);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - i);
    days.push({
      date: toLocalDateKey(d.getTime()),
      tokens: 0,
      sessions: 0,
      apiValueUsd: 0,
    });
  }
  return days;
}

export function walkFilesByExt(
  rootDir: string,
  ext: string,
  minMtimeMs = 0,
  maxDepth = 5,
  maxFiles = 2000,
): string[] {
  const results: Array<{ file: string; mtimeMs: number }> = [];
  if (!rootDir) return [];

  try {
    const st = fs.statSync(rootDir);
    if (st.isFile()) {
      return rootDir.endsWith(ext) ? [rootDir] : [];
    }
    if (!st.isDirectory()) return [];
  } catch {
    return [];
  }

  function visit(dir: string, depth: number): void {
    if (depth > maxDepth || results.length >= maxFiles * 2) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(fullPath, depth + 1);
      } else if (entry.isFile() && entry.name.endsWith(ext)) {
        try {
          const st = fs.statSync(fullPath);
          if (minMtimeMs <= 0 || st.mtimeMs >= minMtimeMs) {
            results.push({ file: fullPath, mtimeMs: st.mtimeMs });
          }
        } catch {
          // Ignore transient/locked files
        }
      }
    }
  }

  visit(rootDir, 0);
  results.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return results.slice(0, maxFiles).map((r) => r.file);
}

export function buildSortedDailyHistory(dailyMap: Map<string, DailyActivity>): DailyActivity[] {
  return [...dailyMap.values()]
    .filter((d) => d.tokens > 0 || d.sessions > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function safeReadTextLines(filePath: string, maxBytes = 24 * 1024 * 1024): string[] {
  try {
    const st = fs.statSync(filePath);
    if (st.size === 0) return [];
    if (st.size <= maxBytes) {
      return fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    }
    // For huge logs, read the trailing chunk so recent 5h/7d events stay fast
    const fd = fs.openSync(filePath, 'r');
    try {
      const buf = Buffer.alloc(maxBytes);
      const start = Math.max(0, st.size - maxBytes);
      const bytesRead = fs.readSync(fd, buf, 0, maxBytes, start);
      const text = buf.subarray(0, bytesRead).toString('utf8');
      const lines = text.split(/\r?\n/);
      // Drop potentially truncated first line
      return start > 0 ? lines.slice(1) : lines;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return [];
  }
}

export function computeSparklineAndBurn(
  events: Array<{ ts: number; tokens: number }>,
  nowMs: number,
): { sparkline5h: number[]; burnRateTokensPerHour: number; oldestIn5hMs: number | null } {
  const buckets = new Array<number>(10).fill(0);
  const bucketMs = FIVE_HOURS_MS / 10; // 30 minutes each
  const windowStart = nowMs - FIVE_HOURS_MS;
  let oldestIn5hMs: number | null = null;
  let total5h = 0;

  for (const ev of events) {
    if (ev.ts < windowStart || ev.ts > nowMs + 60_000) continue;
    total5h += ev.tokens;
    if (oldestIn5hMs === null || ev.ts < oldestIn5hMs) {
      oldestIn5hMs = ev.ts;
    }
    const offset = Math.max(0, Math.min(FIVE_HOURS_MS - 1, ev.ts - windowStart));
    const idx = Math.min(9, Math.floor(offset / bucketMs));
    buckets[idx] += ev.tokens;
  }

  // Estimate burn rate from last 90 minutes (last 3 buckets) if active, else full 5h window
  const recentTokens = buckets[7] + buckets[8] + buckets[9];
  let burnRateTokensPerHour = 0;
  if (recentTokens > 0) {
    burnRateTokensPerHour = Math.round(recentTokens / 1.5);
  } else if (total5h > 0 && oldestIn5hMs !== null) {
    const elapsedHours = Math.max(0.5, (nowMs - oldestIn5hMs) / (60 * 60 * 1000));
    burnRateTokensPerHour = Math.round(total5h / elapsedHours);
  }

  return {
    sparkline5h: buckets.map((v) => Math.round(v)),
    burnRateTokensPerHour,
    oldestIn5hMs,
  };
}
