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
  getDiskCacheEntry,
  recordScannedFiles,
  setDiskCacheEntry,
  SIX_HOURS_MS,
  type DiskCacheEntry,
  type DiskDailyBucket,
} from './diskCache.js';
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
  summary: DiskCacheEntry;
}

const fileCache = new Map<string, CachedClaudeFile>();

function buildClaudeDiskSummary(
  mtimeMs: number,
  size: number,
  fallbackSession: string,
  turns: ParsedTurn[],
): DiskCacheEntry {
  const tokensLifetime = emptyTokenBreakdown();
  const daily: Record<string, DiskDailyBucket> = {};
  const models: Record<string, number> = {};
  const sessionsByDateSets = new Map<string, Set<string>>();
  let firstTs: number | null = null;
  let lastTs: number | null = null;

  for (const turn of turns) {
    if (firstTs === null || turn.ts < firstTs) firstTs = turn.ts;
    if (lastTs === null || turn.ts > lastTs) lastTs = turn.ts;

    addTokenBreakdown(tokensLifetime, turn);
    models[turn.model] = (models[turn.model] ?? 0) + turn.total;

    const dateKey = toLocalDateKey(turn.ts);
    let bucket = daily[dateKey];
    if (!bucket) {
      bucket = { tokens: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
      daily[dateKey] = bucket;
    }
    bucket.tokens += turn.total;
    bucket.input += turn.input;
    bucket.output += turn.output;
    bucket.cacheRead += turn.cacheRead;
    bucket.cacheWrite += turn.cacheWrite;

    let set = sessionsByDateSets.get(dateKey);
    if (!set) {
      set = new Set<string>();
      sessionsByDateSets.set(dateKey, set);
    }
    set.add(turn.sessionId);
  }

  const sessionsByDate: Record<string, string[]> = {};
  for (const [dateKey, set] of sessionsByDateSets.entries()) {
    sessionsByDate[dateKey] = [...set];
  }

  return {
    mtimeMs,
    size,
    provider: 'anthropic',
    sessionId: fallbackSession,
    firstTs,
    lastTs,
    tokensLifetime,
    daily,
    models,
    sessionsByDate,
  };
}

function parseClaudeFile(file: string, st: fs.Stats): CachedClaudeFile {
  const cached = fileCache.get(file);
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
    return cached;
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
  const summary = buildClaudeDiskSummary(st.mtimeMs, st.size, fallbackSession, turns);
  const entry: CachedClaudeFile = { mtimeMs: st.mtimeMs, size: st.size, turns, summary };
  fileCache.set(file, entry);
  return entry;
}

function parseClaudeResetMs(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : raw * 1000;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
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
    recordScannedFiles(this.id, files);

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
    const window7dStartKey = toLocalDateKey(window7dStart);
    const oldFileCutoffMs = ctx.nowMs - SIX_HOURS_MS;

    for (const file of files) {
      let st: fs.Stats;
      try {
        st = fs.statSync(file);
      } catch {
        continue;
      }

      if (st.mtimeMs < oldFileCutoffMs) {
        let summary = getDiskCacheEntry(file, st.mtimeMs, st.size);
        if (!summary) {
          const parsed = parseClaudeFile(file, st);
          summary = parsed.summary;
          setDiskCacheEntry(file, summary);
        }

        if (summary.lastTs !== null && (lastActivityMs === null || summary.lastTs > lastActivityMs)) {
          lastActivityMs = summary.lastTs;
        }
        addTokenBreakdown(tokensLifetime, summary.tokensLifetime);

        let dominantModel = 'claude-sonnet';
        let dominantTokens = -1;
        for (const [model, count] of Object.entries(summary.models)) {
          modelCounts.set(model, (modelCounts.get(model) ?? 0) + count);
          if (count > dominantTokens) {
            dominantModel = model;
            dominantTokens = count;
          }
        }

        for (const [dateKey, bucket] of Object.entries(summary.daily)) {
          const breakdown = {
            input: bucket.input,
            output: bucket.output,
            cacheRead: bucket.cacheRead,
            cacheWrite: bucket.cacheWrite,
            total: bucket.tokens,
          };
          const cost = estimateApiCostUsd(breakdown, dominantModel, this.id, ctx.pricing);

          let histDay = historyMap.get(dateKey);
          if (!histDay) {
            histDay = { date: dateKey, tokens: 0, sessions: 0, apiValueUsd: 0 };
            historyMap.set(dateKey, histDay);
          }
          histDay.tokens += bucket.tokens;
          histDay.apiValueUsd = Number((histDay.apiValueUsd + cost).toFixed(4));

          const day7 = daily7dMap.get(dateKey);
          if (day7) {
            day7.tokens += bucket.tokens;
            day7.apiValueUsd = Number((day7.apiValueUsd + cost).toFixed(4));
          }

          if (dateKey >= window7dStartKey) {
            addTokenBreakdown(tokens7d, breakdown);
            apiValue7dUsd += cost;
          }
        }

        if (summary.sessionsByDate) {
          for (const [dateKey, sids] of Object.entries(summary.sessionsByDate)) {
            let set = dailySessionSets.get(dateKey);
            if (!set) {
              set = new Set<string>();
              dailySessionSets.set(dateKey, set);
            }
            for (const sid of sids) {
              set.add(sid);
              allSessionsLifetime.add(sid);
              if (dateKey >= window7dStartKey) {
                allSessions7d.add(sid);
              }
            }
          }
        }
        continue;
      }

      const { turns } = parseClaudeFile(file, st);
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
      const resetsAtMs = parseClaudeResetMs(live.five_hour.resets_at);
      const expired = resetsAtMs !== null && resetsAtMs <= ctx.nowMs;
      exactFiveHour = {
        usedPercent: expired ? 0 : Math.min(100, Math.max(0, Math.round(live.five_hour.used_percentage))),
        resetsAt: expired || resetsAtMs === null ? null : new Date(resetsAtMs).toISOString(),
        estimatedQuotaUsd: null,
        windowMinutes: 300,
      };
    }

    if (live?.seven_day && typeof live.seven_day.used_percentage === 'number') {
      const resetsAtMs = parseClaudeResetMs(live.seven_day.resets_at);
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
