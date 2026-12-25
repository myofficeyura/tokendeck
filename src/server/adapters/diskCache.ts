import fs from 'node:fs';
import path from 'node:path';
import type { ProviderId, TokenBreakdown } from '../../shared/types.js';
import { DATA_DIR } from '../store.js';

export const SIX_HOURS_MS = 6 * 3600_000;
const INDEX_FILE = path.join(DATA_DIR, 'file_index.json');
const INDEX_VERSION = 1;

export interface DiskDailyBucket {
  tokens: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface DiskCacheEntry {
  mtimeMs: number;
  size: number;
  provider: ProviderId;
  sessionId: string;
  firstTs: number | null;
  lastTs: number | null;
  tokensLifetime: TokenBreakdown;
  daily: Record<string, DiskDailyBucket>;
  models: Record<string, number>;
  sessionsByDate?: Record<string, string[]>;
  sessionIds?: string[];
  latestRateLimitsTs?: number;
  latestRateLimits?: unknown;
}

interface DiskIndexFile {
  version: number;
  entries: Record<string, DiskCacheEntry>;
}

let indexEntries: Record<string, DiskCacheEntry> | null = null;
let flushTimer: NodeJS.Timeout | null = null;
let isFlushing = false;
let flushPending = false;
const seenPaths = new Map<ProviderId, Set<string>>();

function loadDiskIndex(): Record<string, DiskCacheEntry> {
  if (indexEntries !== null) return indexEntries;
  try {
    if (!fs.existsSync(INDEX_FILE)) {
      indexEntries = {};
      return indexEntries;
    }
    const raw = fs.readFileSync(INDEX_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DiskIndexFile>;
    if (parsed && parsed.version === INDEX_VERSION && parsed.entries && typeof parsed.entries === 'object') {
      indexEntries = parsed.entries;
      return indexEntries;
    }
  } catch {
    // Ignore corrupted cache and rebuild lazily
  }
  indexEntries = {};
  return indexEntries;
}

async function writeDiskIndexAsync(): Promise<void> {
  if (isFlushing) {
    flushPending = true;
    return;
  }
  isFlushing = true;
  try {
    const entries = loadDiskIndex();
    await fs.promises.mkdir(DATA_DIR, { recursive: true });
    const tmpFile = `${INDEX_FILE}.tmp`;
    const payload: DiskIndexFile = {
      version: INDEX_VERSION,
      entries,
    };
    await fs.promises.writeFile(tmpFile, JSON.stringify(payload), 'utf8');
    try {
      await fs.promises.rename(tmpFile, INDEX_FILE);
    } catch {
      await fs.promises.writeFile(INDEX_FILE, JSON.stringify(payload), 'utf8');
      await fs.promises.unlink(tmpFile).catch(() => {});
    }
  } catch {
    // Ignore cache write errors in read-only environments
  } finally {
    isFlushing = false;
    if (flushPending) {
      flushPending = false;
      scheduleDiskIndexFlush();
    }
  }
}

export function scheduleDiskIndexFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void writeDiskIndexAsync();
  }, 1500);
  if (typeof flushTimer.unref === 'function') {
    flushTimer.unref();
  }
}

export function getDiskCacheEntry(
  filePath: string,
  mtimeMs: number,
  size: number,
): DiskCacheEntry | null {
  const entries = loadDiskIndex();
  const entry = entries[filePath];
  if (!entry) return null;
  if (entry.mtimeMs !== mtimeMs || entry.size !== size) return null;
  return entry;
}

export function setDiskCacheEntry(filePath: string, entry: DiskCacheEntry): void {
  const entries = loadDiskIndex();
  entries[filePath] = entry;
  scheduleDiskIndexFlush();
}

export function recordScannedFiles(provider: ProviderId, filePaths: string[]): void {
  seenPaths.set(provider, new Set(filePaths));
  const entries = loadDiskIndex();
  const currentSet = seenPaths.get(provider)!;
  let pruned = false;
  for (const [filePath, entry] of Object.entries(entries)) {
    if (entry.provider === provider && !currentSet.has(filePath)) {
      delete entries[filePath];
      pruned = true;
    }
  }
  if (pruned) {
    scheduleDiskIndexFlush();
  }
}
