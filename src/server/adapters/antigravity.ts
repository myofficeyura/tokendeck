import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  ExactSubQuota,
  LocalAdapterScanResult,
  ProviderAdapter,
  ProviderAdapterContext,
} from '../../shared/types.js';
import { CliPoller, runCli } from './cliPoller.js';
import { scanUsage, type LogParser } from './usageLogs.js';
import { statLogFile, type LogFile } from './utils.js';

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

const agyPoller = new CliPoller<ExactSubQuota[]>('agy_cache.json', 45_000, async () => {
  const groups = (JSON.parse(await runCli('agy usage --json')) as AgyUsageOutput).command?.data?.groups ?? [];
  const toUsedPercent = (fraction: number | undefined) =>
    typeof fraction === 'number' ? (1 - fraction) * 100 : null;
  // An unused limit has no reset yet, which agy may report as the Unix epoch
  const toReset = (time: string | null | undefined) => (Date.parse(time ?? '') > 0 ? time! : null);

  const subQuotas = groups.flatMap(({ name = '', buckets = [] }) => {
    const id = /gemini/i.test(name) ? 'gemini' : /claude|gpt/i.test(name) ? 'claude_gpt' : null;
    if (!id) return [];
    const fiveHour = buckets.find((b) => b.window === '5h' || /five\s*hour|5h/i.test(b.name ?? ''));
    const weekly = buckets.find((b) => b.window === 'weekly' || /weekly/i.test(b.name ?? ''));
    return {
      id,
      usedPercent: toUsedPercent(fiveHour?.remaining_fraction),
      resetsAt: toReset(fiveHour?.reset_time),
      weeklyUsedPercent: toUsedPercent(weekly?.remaining_fraction),
      weeklyResetsAt: toReset(weekly?.reset_time),
    };
  });
  return subQuotas.length > 0 ? subQuotas : null;
});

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
    agyPoller.refresh();
    const limits = agyPoller.latest;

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
      providerId: this.id,
      detected: limits !== null || fs.existsSync(baseDir),
      planType: null,
      exactFiveHour: null,
      exactWeekly: null,
      exactUpdatedMs: limits?.fetchedAt ?? 0,
      exactCredits: null,
      exactSubQuotas: limits?.data ?? null,
      hookStatus: null,
      note: limits
        ? 'Exact 5h & weekly limits auto-synced from the official `agy usage --json` CLI; tokens & sessions from ~/.gemini/antigravity.'
        : agyPoller.refreshing
          ? 'Fetching live limits from the official `agy usage --json` CLI…'
          : 'Install and sign in to the official Antigravity CLI (`agy` 1.5.22 or later) for live limits.',
    };
  }
}
