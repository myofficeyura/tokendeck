import os from 'node:os';
import path from 'node:path';
import type {
  LocalAdapterScanResult,
  ProviderAdapter,
  ProviderAdapterContext,
  QuotaWindowState,
} from '../../shared/types.js';
import { getClaudeHookStatus, readClaudeLiveQuota, type ClaudeLiveWindow } from '../claudeHook.js';
import { CliPoller, runCli } from './cliPoller.js';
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

interface ClaudeUsageWindow {
  utilization?: number | null;
  resets_at?: string | null;
}

interface ClaudeUsageReply {
  response?: {
    response?: {
      rate_limits?: {
        five_hour?: ClaudeUsageWindow | null;
        seven_day?: ClaudeUsageWindow | null;
        /** Left out when the usage server did not answer and the CLI repeats its last known numbers */
        model_scoped?: unknown[];
      } | null;
    };
  };
}

type ClaudeLimits = Record<'five_hour' | 'seven_day', ClaudeLiveWindow | null>;

/**
 * Claude Code's own /usage data, over the protocol its Agent SDK uses: no prompt is sent, so it costs no
 * quota, and the CLI signs in by itself. Safe mode keeps the user's hooks, plugins and MCP servers out of it.
 * shortcut: get_usage is marked experimental, switch to its stable name once the Agent SDK has one.
 */
const claudePoller: CliPoller<ClaudeLimits> = new CliPoller('claude_usage_cache.json', 2 * 60_000, async () => {
  const stdout = await runCli(
    'claude -p --safe-mode --strict-mcp-config --no-session-persistence --verbose --input-format stream-json --output-format stream-json',
    `${JSON.stringify({ type: 'control_request', request_id: 'usage', request: { subtype: 'get_usage', skip_behaviors: true } })}\n`,
  );
  const reply = stdout.split('\n').find((line) => line.includes('"control_response"'));
  const limits = (JSON.parse(reply ?? '{}') as ClaudeUsageReply).response?.response?.rate_limits;
  const toLive = (window: ClaudeUsageWindow | null | undefined) =>
    typeof window?.utilization === 'number'
      ? { used_percentage: window.utilization, resets_at: window.resets_at }
      : null;
  const data = { five_hour: toLive(limits?.five_hour), seven_day: toLive(limits?.seven_day) };
  // A repeat of what is already known must keep its age
  const isRepeat = !limits?.model_scoped && JSON.stringify(data) === JSON.stringify(claudePoller.latest?.data);
  return isRepeat || !(data.five_hour || data.seven_day) ? null : data;
});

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
    // Rounded down like /usage does; the epsilon undoes float noise such as 28.999999999999996
    usedPercent: Math.floor(live.used_percentage + 1e-9),
    resetsAt: Number.isFinite(ms) ? new Date(ms).toISOString() : null,
    windowMinutes,
  };
}

/**
 * For a hook reading that arrived after the CLI's. Any open session re-sends the numbers of its own last
 * reply, however old, so the hook counts only for a later window or a higher percentage in the same one.
 */
export function furthestWindow(
  cli: QuotaWindowState | null,
  hook: QuotaWindowState | null,
  nowMs: number,
): QuotaWindowState | null {
  if (!cli || !hook) return cli ?? hook;
  const aheadMs = Date.parse(hook.resetsAt ?? '') - (Date.parse(cli.resetsAt ?? '') || nowMs);
  const isLaterWindow = aheadMs > 60_000;
  const isSameWindow = Math.abs(aheadMs) <= 60_000;
  return isLaterWindow || (isSameWindow && hook.usedPercent! > cli.usedPercent!) ? hook : cli;
}

export class ClaudeAdapter implements ProviderAdapter {
  readonly id = 'anthropic' as const;

  getDefaultPaths(): string[] {
    return [path.join(os.homedir(), '.claude', 'projects')];
  }

  scan({ customPath, nowMs }: ProviderAdapterContext): LocalAdapterScanResult {
    const files = findJsonlFiles(customPath ?? this.getDefaultPaths()[0]);
    const { usage } = scanUsage(this.id, files, nowMs, createClaudeParser);

    claudePoller.refresh();
    const cli = claudePoller.latest;
    const hook = readClaudeLiveQuota();
    const hookStatus = getClaudeHookStatus(hook);
    const cliMs = cli?.fetchedAt ?? 0;
    const hookMs = Date.parse(hook?.updatedAt ?? '') || 0;
    const latestWindow = (key: 'five_hour' | 'seven_day', windowMinutes: number) => {
      const fromCli = toQuotaWindow(cli?.data[key], windowMinutes);
      const fromHook = toQuotaWindow(hook?.[key], windowMinutes);
      return hookMs > cliMs ? furthestWindow(fromCli, fromHook, nowMs) : (fromCli ?? fromHook);
    };
    const exactFiveHour = latestWindow('five_hour', 300);
    const detected = files.length > 0 || exactFiveHour !== null;

    return {
      ...usage,
      providerId: this.id,
      detected,
      planType: null,
      exactFiveHour,
      exactWeekly: latestWindow('seven_day', 10080),
      exactUpdatedMs: Math.max(cliMs, hookMs),
      exactCredits: null,
      exactSubQuotas: null,
      hookStatus,
      note: cli
        ? 'Exact 5h & weekly limits read from the official Claude Code CLI, the same numbers as /usage.'
        : claudePoller.refreshing
          ? 'Reading live limits from the official Claude Code CLI…'
          : 'Install the official Claude Code CLI (`claude`) and sign in for live limits, however you use Claude.',
    };
  }
}
