import os from 'node:os';
import path from 'node:path';
import type {
  LocalAdapterScanResult,
  ProviderAdapter,
  ProviderAdapterContext,
  QuotaWindowState,
} from '../../shared/types.js';
import { getClaudeHookStatus, readClaudeLiveQuota, type ClaudeLiveWindow } from '../claudeHook.js';
import { scanUsage, type LogParser } from './usageLogs.js';
import { findJsonlFiles, type LogFile } from './utils.js';

interface ClaudeRecord {
  type?: string;
  timestamp?: string;
  sessionId?: string;
  message?: {
    id?: string;
    usage?: {
      input_tokens?: number;
      output_tokens?: number;
      cache_read_input_tokens?: number;
      cache_creation_input_tokens?: number;
    };
  };
}

function createClaudeParser(file: LogFile): LogParser {
  const events: LogParser['events'] = new Map();
  return {
    markers: ['"usage"'],
    events,
    onRecord(record: ClaudeRecord) {
      const usage = record.message?.usage;
      const ts = Date.parse(record.timestamp ?? '');
      if (record.type !== 'assistant' || !usage || !Number.isFinite(ts)) return;

      const input = Math.max(0, usage.input_tokens ?? 0);
      const output = Math.max(0, usage.output_tokens ?? 0);
      const cacheRead = Math.max(0, usage.cache_read_input_tokens ?? 0);
      const cacheWrite = Math.max(0, usage.cache_creation_input_tokens ?? 0);
      const total = input + output + cacheRead + cacheWrite;
      if (total === 0) return;

      // Claude Code logs a message several times while it streams; the largest output is the final one
      const key = record.message?.id ?? `#${events.size}`;
      const prev = events.get(key);
      if (prev && prev.output > output) return;
      events.set(key, {
        ts,
        sessionId: record.sessionId ?? file.sessionId,
        input,
        output,
        cacheRead,
        cacheWrite,
        total,
      });
    },
  };
}

function toQuotaWindow(live: ClaudeLiveWindow | null | undefined, windowMinutes: number): QuotaWindowState | null {
  if (typeof live?.used_percentage !== 'number') return null;
  // Claude Code sends Unix seconds; ISO strings are accepted too
  const raw = live.resets_at;
  const ms = typeof raw === 'number' ? (raw > 1e12 ? raw : raw * 1000) : Date.parse(raw ?? '');
  return {
    usedPercent: live.used_percentage,
    resetsAt: Number.isFinite(ms) ? new Date(ms).toISOString() : null,
    windowMinutes,
  };
}

export class ClaudeAdapter implements ProviderAdapter {
  readonly id = 'anthropic' as const;

  getDefaultPaths(): string[] {
    return [path.join(os.homedir(), '.claude', 'projects')];
  }

  scan({ customPath, nowMs }: ProviderAdapterContext): LocalAdapterScanResult {
    const files = findJsonlFiles(customPath ?? this.getDefaultPaths()[0]);
    const { usage } = scanUsage(this.id, files, nowMs, createClaudeParser);

    const live = readClaudeLiveQuota();
    const hookStatus = getClaudeHookStatus(live);
    const exactFiveHour = toQuotaWindow(live?.five_hour, 300);
    const detected = files.length > 0 || exactFiveHour !== null;

    return {
      ...usage,
      providerId: this.id,
      detected,
      planType: null,
      exactFiveHour,
      exactWeekly: toQuotaWindow(live?.seven_day, 10080),
      exactUpdatedMs: Date.parse(live?.updatedAt ?? '') || 0,
      exactCredits: null,
      exactSubQuotas: null,
      hookStatus,
      note: exactFiveHour
        ? 'Exact 5h & weekly limits auto-synced from the official Claude Code statusLine hook.'
        : hookStatus.installed
          ? 'Claude Code hook active. Limits update on every Claude Code prompt.'
          : detected
            ? 'Token history scanned from ~/.claude/projects. Enable the Claude Code hook for live limits.'
            : 'No local Claude Code logs found at ~/.claude/projects.',
    };
  }
}
