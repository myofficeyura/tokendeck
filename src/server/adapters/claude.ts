import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  DailyActivity,
  LocalAdapterScanResult,
  ProviderAdapter,
  ProviderAdapterContext,
  QuotaWindowState,
} from '../../shared/types.js';
import {
  addTokenBreakdown,
  emptyTokenBreakdown,
  estimateApiCostUsd,
} from '../../shared/pricing.js';
import { getClaudeHookStatus, readClaudeLiveQuota } from '../claudeHook.js';
import {
  buildSortedDailyHistory,
  computeSparklineAndBurn,
  createEmptyDaily7d,
  FIVE_HOURS_MS,
  safeReadTextLines,
  SEVEN_DAYS_MS,
  toLocalDateKey,
  walkFilesByExt,
} from './utils.js';

interface ParsedTurn {
  ts: number;
  model: string;
  sessionId: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  total: number;
}

interface CachedClaudeFile {
  mtimeMs: number;
  size: number;
  turns: ParsedTurn[];
}

const fileCache = new Map<string, CachedClaudeFile>();

function parseClaudeFile(file: string): ParsedTurn[] {
  let st: fs.Stats;
  try {
    st = fs.statSync(file);
  } catch {
    return [];
  }
  const cached = fileCache.get(file);
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
    return cached.turns;
  }

  const fallbackSession = path.basename(file, '.jsonl');
  const lines = safeReadTextLines(file, 32 * 1024 * 1024);
  const dedupedByMsgId = new Map<string, ParsedTurn>();
  const unkeyed: ParsedTurn[] = [];

  for (const line of lines) {
    if (!line || !line.includes('"usage"')) continue;
    let obj: {
      type?: string;
      timestamp?: string;
      sessionId?: string;
      message?: {
        id?: string;
        model?: string;
        usage?: {
          input_tokens?: number;
          output_tokens?: number;
          cache_read_input_tokens?: number;
          cache_creation_input_tokens?: number;
        };
      };
    };
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    if (obj.type !== 'assistant' || !obj.message?.usage) continue;
    const ts = obj.timestamp ? Date.parse(obj.timestamp) : NaN;
    if (!Number.isFinite(ts)) continue;

    const u = obj.message.usage;
    const input = Math.max(0, u.input_tokens ?? 0);
    const output = Math.max(0, u.output_tokens ?? 0);
    const cacheRead = Math.max(0, u.cache_read_input_tokens ?? 0);
    const cacheWrite = Math.max(0, u.cache_creation_input_tokens ?? 0);
    const total = input + output + cacheRead + cacheWrite;
    if (total === 0) continue;

    const turn: ParsedTurn = {
      ts,
      model: obj.message.model ?? 'claude-sonnet',
      sessionId: obj.sessionId ?? fallbackSession,
      input,
      output,
      cacheRead,
      cacheWrite,
      total,
    };

    const msgId = obj.message.id;
    if (msgId) {
      const prev = dedupedByMsgId.get(msgId);
      if (!prev || turn.output > prev.output || (turn.output === prev.output && turn.ts >= prev.ts)) {
        dedupedByMsgId.set(msgId, turn);
      }
    } else {
      unkeyed.push(turn);
    }
  }

  const turns = [...dedupedByMsgId.values(), ...unkeyed];
  fileCache.set(file, { mtimeMs: st.mtimeMs, size: st.size, turns });
  return turns;
}

export class ClaudeAdapter implements ProviderAdapter {
  readonly id = 'anthropic' as const;
  readonly displayName = 'Claude Code';
  readonly poolType = 'shared' as const;
  readonly syncCapability = 'hybrid' as const;

  getDefaultPaths(): string[] {
    return [path.join(os.homedir(), '.claude', 'projects')];
  }

  async scan(ctx: ProviderAdapterContext): Promise<LocalAdapterScanResult> {
    const defaultPaths = this.getDefaultPaths();
    const pathsChecked = ctx.customPath ? [ctx.customPath, ...defaultPaths] : defaultPaths;
    const targetDir = ctx.customPath || defaultPaths[0];
    const dirExists = fs.existsSync(targetDir);

    const files = dirExists ? walkFilesByExt(targetDir, '.jsonl', 0, 5, 1500) : [];

    const daily7dMap = new Map(createEmptyDaily7d(ctx.nowMs).map((d) => [d.date, d]));
    const historyMap = new Map<string, DailyActivity>();
    const dailySessionSets = new Map<string, Set<string>>();
    const allSessions7d = new Set<string>();
    const allSessionsLifetime = new Set<string>();
    const modelCounts = new Map<string, number>();

    const tokens5h = emptyTokenBreakdown();
    const tokens7d = emptyTokenBreakdown();
    const tokensLifetime = emptyTokenBreakdown();
    let apiValue5hUsd = 0;
    let apiValue7dUsd = 0;
    const events5h: Array<{ ts: number; tokens: number }> = [];

    let lastActivityMs: number | null = null;
    const window5hStart = ctx.nowMs - FIVE_HOURS_MS;
    const window7dStart = ctx.nowMs - SEVEN_DAYS_MS;

    for (const file of files) {
      const turns = parseClaudeFile(file);
      for (const turn of turns) {
        const dateKey = toLocalDateKey(turn.ts);
        const cost = estimateApiCostUsd(
          {
            input: turn.input,
            output: turn.output,
            cacheRead: turn.cacheRead,
            cacheWrite: turn.cacheWrite,
            total: turn.total,
          },
          turn.model,
          this.id,
          ctx.pricing,
        );

        let histDay = historyMap.get(dateKey);
        if (!histDay) {
          histDay = { date: dateKey, tokens: 0, sessions: 0, apiValueUsd: 0 };
          historyMap.set(dateKey, histDay);
        }
        histDay.tokens += turn.total;
        histDay.apiValueUsd = Number((histDay.apiValueUsd + cost).toFixed(4));

        if (!dailySessionSets.has(dateKey)) dailySessionSets.set(dateKey, new Set());
        dailySessionSets.get(dateKey)!.add(turn.sessionId);
        allSessionsLifetime.add(turn.sessionId);
        addTokenBreakdown(tokensLifetime, turn);
        modelCounts.set(turn.model, (modelCounts.get(turn.model) ?? 0) + turn.total);

        const day7 = daily7dMap.get(dateKey);
        if (day7) {
          day7.tokens += turn.total;
          day7.apiValueUsd = Number((day7.apiValueUsd + cost).toFixed(4));
        }

        if (turn.ts >= window7dStart) {
          allSessions7d.add(turn.sessionId);
          addTokenBreakdown(tokens7d, turn);
          apiValue7dUsd += cost;
        }

        if (turn.ts >= window5hStart) {
          addTokenBreakdown(tokens5h, turn);
          apiValue5hUsd += cost;
          events5h.push({ ts: turn.ts, tokens: turn.total });
        }

        if (lastActivityMs === null || turn.ts > lastActivityMs) {
          lastActivityMs = turn.ts;
        }
      }
    }

    for (const [dateKey, day] of historyMap.entries()) {
      day.sessions = dailySessionSets.get(dateKey)?.size ?? 0;
    }
    for (const [dateKey, day] of daily7dMap.entries()) {
      day.sessions = dailySessionSets.get(dateKey)?.size ?? 0;
    }

    const { sparkline5h, burnRateTokensPerHour, oldestIn5hMs } = computeSparklineAndBurn(
      events5h,
      ctx.nowMs,
    );

    let topModel: string | null = null;
    let topModelTokens = 0;
    for (const [model, count] of modelCounts.entries()) {
      if (count > topModelTokens) {
        topModel = model;
        topModelTokens = count;
      }
    }

    const live = readClaudeLiveQuota();
    const hookStatus = getClaudeHookStatus();
    let exactFiveHour: QuotaWindowState | null = null;
    let exactWeekly: QuotaWindowState | null = null;

    if (live?.five_hour && typeof live.five_hour.used_percentage === 'number') {
      const resetsAtMs =
        typeof live.five_hour.resets_at === 'number' ? live.five_hour.resets_at * 1000 : null;
      const expired = resetsAtMs !== null && resetsAtMs <= ctx.nowMs;
      exactFiveHour = {
        usedPercent: expired ? 0 : Math.min(100, Math.max(0, Math.round(live.five_hour.used_percentage))),
        resetsAt: expired || resetsAtMs === null ? null : new Date(resetsAtMs).toISOString(),
        estimatedQuotaUsd: null,
        windowMinutes: 300,
      };
    }

    if (live?.seven_day && typeof live.seven_day.used_percentage === 'number') {
      const resetsAtMs =
        typeof live.seven_day.resets_at === 'number' ? live.seven_day.resets_at * 1000 : null;
      const expired = resetsAtMs !== null && resetsAtMs <= ctx.nowMs;
      exactWeekly = {
        usedPercent: expired ? 0 : Math.min(100, Math.max(0, Math.round(live.seven_day.used_percentage))),
        resetsAt: expired || resetsAtMs === null ? null : new Date(resetsAtMs).toISOString(),
        estimatedQuotaUsd: null,
        windowMinutes: 10080,
      };
    }

    const detected = (dirExists && files.length > 0) || exactFiveHour !== null;
    const hasExactQuota = exactFiveHour !== null;
    const estimatedWindowResetsAt =
      oldestIn5hMs !== null ? new Date(oldestIn5hMs + FIVE_HOURS_MS).toISOString() : null;

    return {
      providerId: this.id,
      detected,
      syncCapability: hasExactQuota || hookStatus.installed ? 'auto' : 'hybrid',
      pathsChecked,
      matchedPath: dirExists ? targetDir : null,
      filesScanned: files.length,
      sessionCount7d: allSessions7d.size,
      sessionCountLifetime: allSessionsLifetime.size,
      lastActivityAt: lastActivityMs !== null ? new Date(lastActivityMs).toISOString() : null,
      planType: null,
      tokens5h,
      tokens7d,
      tokensLifetime,
      apiValue5hUsd: Number(apiValue5hUsd.toFixed(2)),
      apiValue7dUsd: Number(apiValue7dUsd.toFixed(2)),
      sparkline5h,
      burnRateTokensPerHour,
      estimatedWindowResetsAt,
      exactFiveHour,
      exactWeekly,
      exactCredits: null,
      exactSubQuotas: null,
      daily7d: [...daily7dMap.values()],
      dailyHistory: buildSortedDailyHistory(historyMap),
      topModel,
      note: hasExactQuota
        ? 'Exact 5h & weekly limits auto-synced from official Claude Code statusLine hook.'
        : hookStatus.installed
          ? 'Official Claude Code hook active — exact limits update automatically on every Claude Code prompt.'
          : detected
            ? 'Token history scanned from ~/.claude/projects. Enable the official Claude Code hook for automatic live limits.'
            : 'No local Claude Code logs found at ~/.claude/projects.',
    };
  }
}
