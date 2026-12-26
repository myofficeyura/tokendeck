import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  ExactSubQuota,
  LocalAdapterScanResult,
  ProviderAdapter,
  ProviderAdapterContext,
} from '../../shared/types.js';
import { DATA_DIR, writeFileAtomic } from '../store.js';
import { scanUsage, type LogParser } from './usageLogs.js';
import { statLogFile, type LogFile } from './utils.js';

const execFileAsync = promisify(execFile);

const AGY_CACHE_FILE = path.join(DATA_DIR, 'agy_cache.json');
const AGY_STALE_MS = 45_000;

interface AgyUsageOutput {
  command?: {
    data?: {
      groups?: Array<{
        name?: string;
        buckets?: Array<{ name?: string; window?: string; remaining_fraction?: number; reset_time?: string | null }>;
      }>;
    };
  };
}

let agySubQuotas: ExactSubQuota[] | null = null;
let agyCacheLoaded = false;
let agyRefreshing = false;
let agyLastAttemptMs = 0;
let agySettledListener: (() => void) | null = null;

function loadAgyCache(): void {
  if (agyCacheLoaded) return;
  agyCacheLoaded = true;
  try {
    const cached = JSON.parse(fs.readFileSync(AGY_CACHE_FILE, 'utf8')) as {
      subQuotas?: ExactSubQuota[];
      fetchedAt?: number;
    };
    if (Array.isArray(cached.subQuotas) && cached.subQuotas.length > 0) {
      agySubQuotas = cached.subQuotas;
      agyLastAttemptMs = cached.fetchedAt ?? 0;
    }
  } catch {
    // Missing or corrupted cache
  }
}

export function isAgyRefreshing(): boolean {
  return agyRefreshing;
}

/** Called when a background refresh ends, whether or not it succeeded. */
export function onAgySettled(listener: () => void): void {
  agySettledListener = listener;
}

/** Runs in the background: `agy` takes seconds, so scans use the last known values meanwhile. */
export function triggerAgyRefresh(force = false): void {
  loadAgyCache();
  if (agyRefreshing || (!force && Date.now() - agyLastAttemptMs < AGY_STALE_MS)) return;

  agyRefreshing = true;
  agyLastAttemptMs = Date.now();
  void fetchAgyUsage()
    .then((subQuotas) => {
      if (subQuotas.length === 0) return;
      agySubQuotas = subQuotas;
      void writeFileAtomic(AGY_CACHE_FILE, JSON.stringify({ subQuotas, fetchedAt: Date.now() })).catch(() => {});
    })
    .catch(() => {
      // Not installed, signed out or timed out: keep the last known values
    })
    .finally(() => {
      agyRefreshing = false;
      agySettledListener?.();
    });
}

async function fetchAgyUsage(): Promise<ExactSubQuota[]> {
  const { stdout } = await execFileAsync(process.platform === 'win32' ? 'agy.exe' : 'agy', ['usage', '--json'], {
    timeout: 8000,
    windowsHide: true,
    maxBuffer: 2 * 1024 * 1024,
  });
  const groups = (JSON.parse(stdout) as AgyUsageOutput).command?.data?.groups ?? [];
  const toUsedPercent = (fraction: number | undefined) =>
    typeof fraction === 'number' ? (1 - fraction) * 100 : null;

  return groups.flatMap(({ name = '', buckets = [] }) => {
    const id = /gemini/i.test(name) ? 'gemini' : /claude|gpt/i.test(name) ? 'claude_gpt' : null;
    if (!id) return [];
    const fiveHour = buckets.find((b) => b.window === '5h' || /five\s*hour|5h/i.test(b.name ?? ''));
    const weekly = buckets.find((b) => b.window === 'weekly' || /weekly/i.test(b.name ?? ''));
    return {
      id,
      usedPercent: toUsedPercent(fiveHour?.remaining_fraction),
      resetsAt: fiveHour?.reset_time ?? null,
      weeklyUsedPercent: toUsedPercent(weekly?.remaining_fraction),
      weeklyResetsAt: weekly?.reset_time ?? null,
    };
  });
}

interface TranscriptRecord {
  created_at?: string;
  input_tokens?: number;
  cache_read_tokens?: number;
  output_tokens?: number;
}

function createTranscriptParser(file: LogFile): LogParser {
  const events: LogParser['events'] = new Map();
  return {
    markers: ['"input_tokens"'],
    events,
    onRecord(record: TranscriptRecord) {
      const input = Math.max(0, record.input_tokens ?? 0);
      const cacheRead = Math.max(0, record.cache_read_tokens ?? 0);
      const output = Math.max(0, record.output_tokens ?? 0);
      const total = input + cacheRead + output;
      const ts = record.created_at ? Date.parse(record.created_at) : file.mtimeMs;
      if (total === 0 || !Number.isFinite(ts)) return;
      events.set(`#${events.size}`, {
        ts,
        sessionId: file.sessionId,
        input,
        output,
        cacheRead,
        cacheWrite: 0,
        total,
      });
    },
  };
}

function listDir(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

export class AntigravityAdapter implements ProviderAdapter {
  readonly id = 'antigravity' as const;

  getDefaultPaths(): string[] {
    return [path.join(os.homedir(), '.gemini', 'antigravity')];
  }

  scan({ customPath, nowMs }: ProviderAdapterContext): LocalAdapterScanResult {
    triggerAgyRefresh();

    const baseDir = customPath && fs.existsSync(customPath) ? customPath : this.getDefaultPaths()[0];
    const brainDir = path.join(baseDir, 'brain');
    const convDir = path.join(baseDir, 'conversations');
    const files: LogFile[] = [];
    const sessions = new Map<string, { ts: number; sessionId: string }>();

    for (const entry of listDir(brainDir)) {
      if (!entry.isDirectory()) continue;
      const folder = path.join(brainDir, entry.name);
      const folderStat = statLogFile(folder, entry.name);
      if (folderStat) sessions.set(entry.name, { ts: folderStat.mtimeMs, sessionId: entry.name });
      const log = statLogFile(path.join(folder, '.system_generated', 'logs', 'transcript.jsonl'), entry.name);
      if (log) files.push(log);
    }

    // Older conversations may exist only here, without a brain folder
    for (const entry of listDir(convDir)) {
      const id = entry.name.replace(/\.[^.]+$/, '');
      if (!id || sessions.has(id)) continue;
      const stat = statLogFile(path.join(convDir, entry.name), id);
      if (stat) sessions.set(id, { ts: stat.mtimeMs, sessionId: id });
    }

    const { usage } = scanUsage(this.id, files, nowMs, createTranscriptParser, [...sessions.values()]);

    return {
      ...usage,
      filesScanned: sessions.size,
      estimatedWindowResetsAt: null,
      providerId: this.id,
      detected: agySubQuotas !== null || fs.existsSync(baseDir),
      planType: null,
      exactFiveHour: null,
      exactWeekly: null,
      exactUpdatedMs: 0,
      exactCredits: null,
      exactSubQuotas: agySubQuotas,
      hookStatus: null,
      note: agySubQuotas
        ? 'Exact 5h & weekly limits auto-synced from the official `agy usage --json` CLI; tokens & sessions from ~/.gemini/antigravity.'
        : agyRefreshing
          ? 'Fetching live limits from the official `agy usage --json` CLI…'
          : 'Install and sign in to the official Antigravity CLI (`agy`) for live limits.',
    };
  }
}
