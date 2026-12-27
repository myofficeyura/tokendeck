import os from 'node:os';
import path from 'node:path';
import type {
  LocalAdapterScanResult,
  ProviderAdapter,
  ProviderAdapterContext,
  QuotaWindowState,
} from '../../shared/types.js';
import { scanUsage, type CodexRateLimits, type LogParser } from './usageLogs.js';
import { findJsonlFiles, type LogFile } from './utils.js';

interface CodexRecord {
  type?: string;
  timestamp?: string;
  payload?: {
    type?: string;
    info?: { last_token_usage?: Record<string, number> } | null;
    usage?: Record<string, number>;
    rate_limits?: CodexRateLimits | null;
  };
}

function createCodexParser(file: LogFile): LogParser {
  let sawTokenCount = false;
  const parser: LogParser = {
    markers: ['"token_count"', '"token_usage_record"'],
    events: new Map(),
    startedAt: file.mtimeMs,
    onRecord({ type, timestamp, payload }: CodexRecord) {
      const ts = Date.parse(timestamp ?? '');
      if (!payload || !Number.isFinite(ts)) return;
      parser.startedAt = Math.min(parser.startedAt!, ts);

      let raw: Record<string, number> | undefined;
      if (type === 'event_msg' && payload.type === 'token_count') {
        const limits = payload.rate_limits;
        // Some models have a limit of their own, logged under another id
        const isMainLimit = (limits?.limit_id ?? 'codex') === 'codex';
        if (limits && isMainLimit && ts >= (parser.rateLimits?.ts ?? 0)) {
          parser.rateLimits = { ts, data: limits };
        }
        raw = payload.info?.last_token_usage;
        sawTokenCount ||= raw !== undefined;
      } else if (type === 'token_usage_record' && !sawTokenCount) {
        raw = payload.usage;
      }
      if (!raw) return;

      const totalInput = Math.max(0, raw.input_tokens ?? 0);
      const cacheRead = Math.min(totalInput, Math.max(0, raw.cached_input_tokens ?? 0));
      const cacheWrite = Math.max(0, raw.cache_write_input_tokens ?? 0);
      const output = Math.max(0, raw.output_tokens ?? 0);
      const total = Math.max(0, raw.total_tokens ?? totalInput + cacheWrite + output);
      if (total === 0) return;
      parser.events.set(`#${parser.events.size}`, {
        ts,
        sessionId: file.sessionId,
        input: totalInput - cacheRead,
        output,
        cacheRead,
        cacheWrite,
        total,
      });
    },
  };
  return parser;
}

function toQuotaWindow(limit: CodexRateLimits['primary'], defaultMinutes: number): QuotaWindowState | null {
  if (typeof limit?.used_percent !== 'number') return null;
  return {
    usedPercent: limit.used_percent,
    resetsAt: typeof limit.resets_at === 'number' ? new Date(limit.resets_at * 1000).toISOString() : null,
    windowMinutes: limit.window_minutes ?? defaultMinutes,
  };
}

export class CodexAdapter implements ProviderAdapter {
  readonly id = 'openai' as const;

  getDefaultPaths(): string[] {
    const base = path.join(os.homedir(), '.codex');
    return [path.join(base, 'sessions'), path.join(base, 'archived_sessions')];
  }

  scan({ customPath, nowMs }: ProviderAdapterContext): LocalAdapterScanResult {
    const roots = customPath ? [customPath] : this.getDefaultPaths();
    const files = roots.flatMap((root) => findJsonlFiles(root));
    const { usage, rateLimits } = scanUsage(this.id, files, nowMs, createCodexParser);

    const limits = rateLimits?.data;
    const exactFiveHour = toQuotaWindow(limits?.primary, 300);
    const balance = Number.parseFloat(String(limits?.credits?.balance));

    return {
      ...usage,
      providerId: this.id,
      detected: files.length > 0,
      planType: limits?.plan_type ?? null,
      exactFiveHour,
      exactWeekly: toQuotaWindow(limits?.secondary, 10080),
      exactUpdatedMs: rateLimits?.ts ?? 0,
      exactCredits: limits?.credits
        ? { hasCredits: Boolean(limits.credits.has_credits), balanceUsd: Number.isFinite(balance) ? balance : null }
        : null,
      exactSubQuotas: null,
      hookStatus: null,
      note: exactFiveHour
        ? 'Exact 5h & weekly limits auto-synced from local Codex rollout logs.'
        : files.length > 0
          ? 'Token activity scanned from local Codex logs. Run a Codex turn to record exact limits.'
          : 'No local Codex session logs found under ~/.codex.',
    };
  }
}
