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

interface CodexRateLimits {
  primary?: { used_percent?: number; window_minutes?: number; resets_at?: number | null } | null;
  secondary?: { used_percent?: number; window_minutes?: number; resets_at?: number | null } | null;
  credits?: { has_credits?: boolean; unlimited?: boolean; balance?: string | number | null } | null;
  plan_type?: string | null;
}

interface CodexEvent {
  ts: number;
  model: string;
  sessionId: string;
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  total: number;
}

interface CachedCodexFile {
  mtimeMs: number;
  size: number;
  sessionId: string;
  events: CodexEvent[];
  latestRateLimitsTs: number;
  latestRateLimits: CodexRateLimits | null;
  firstTs: number | null;
  summary: DiskCacheEntry;
}

const fileCache = new Map<string, CachedCodexFile>();

function buildCodexDiskSummary(
  mtimeMs: number,
  size: number,
  sessionId: string,
  firstTs: number | null,
  events: CodexEvent[],
  latestRateLimitsTs: number,
  latestRateLimits: CodexRateLimits | null,
): DiskCacheEntry {
  const tokensLifetime = emptyTokenBreakdown();
  const daily: Record<string, DiskDailyBucket> = {};
  const models: Record<string, number> = {};
  let lastTs: number | null = firstTs;

  for (const ev of events) {
    if (lastTs === null || ev.ts > lastTs) lastTs = ev.ts;
    addTokenBreakdown(tokensLifetime, ev);
    models[ev.model] = (models[ev.model] ?? 0) + ev.total;

    const dateKey = toLocalDateKey(ev.ts);
    let bucket = daily[dateKey];
    if (!bucket) {
      bucket = { tokens: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
      daily[dateKey] = bucket;
    }
    bucket.tokens += ev.total;
    bucket.input += ev.input;
    bucket.output += ev.output;
    bucket.cacheRead += ev.cacheRead;
    bucket.cacheWrite += ev.cacheWrite;
  }

  return {
    mtimeMs,
    size,
    provider: 'openai',
    sessionId,
    firstTs,
    lastTs,
    tokensLifetime,
    daily,
    models,
    latestRateLimitsTs,
    latestRateLimits,
  };
}

function parseCodexFile(file: string, st: fs.Stats): CachedCodexFile {
  const cached = fileCache.get(file);
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
    return cached;
  }

  const sessionId = path.basename(file, '.jsonl');
  const lines = safeReadTextLines(file, 32 * 1024 * 1024);
  const events: CodexEvent[] = [];
  let currentModel = 'codex-default';
  let fileSawTokenCount = false;
  let latestRateLimitsTs = -1;
  let latestRateLimits: CodexRateLimits | null = null;
  let firstTs: number | null = null;

  const pushUsage = (
    ts: number,
    model: string,
    raw: Record<string, number>,
  ) => {
    const totalInput = Math.max(0, raw.input_tokens ?? 0);
    const cacheRead = Math.min(totalInput, Math.max(0, raw.cached_input_tokens ?? 0));
    const cacheWrite = Math.max(0, raw.cache_write_input_tokens ?? 0);
    const uncachedInput = Math.max(0, totalInput - cacheRead);
    const output = Math.max(0, raw.output_tokens ?? 0);
    const total = Math.max(0, raw.total_tokens ?? uncachedInput + cacheRead + cacheWrite + output);
    if (total === 0) return;

    events.push({
      ts,
      model,
      sessionId,
      input: uncachedInput,
      cacheRead,
      cacheWrite,
      output,
      total,
    });
  };

  for (const line of lines) {
    if (!line) continue;
    if (
      !line.includes('"turn_context"') &&
      !line.includes('"token_count"') &&
      !line.includes('"token_usage_record"')
    ) {
      continue;
    }
    let obj: {
      type?: string;
      timestamp?: string;
      payload?: {
        type?: string;
        model?: string;
        info?: { last_token_usage?: Record<string, number> };
        usage?: Record<string, number>;
        rate_limits?: CodexRateLimits | null;
      };
    };
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    const p = obj.payload;
    if (!p) continue;
    if (obj.type === 'turn_context' && typeof p.model === 'string') {
      currentModel = p.model;
      continue;
    }

    const ts = obj.timestamp ? Date.parse(obj.timestamp) : NaN;
    if (!Number.isFinite(ts)) continue;
    if (firstTs === null || ts < firstTs) firstTs = ts;

    if (obj.type === 'event_msg' && p.type === 'token_count') {
      if (p.rate_limits && ts >= latestRateLimitsTs) {
        latestRateLimitsTs = ts;
        latestRateLimits = p.rate_limits;
      }
      if (p.info?.last_token_usage) {
        fileSawTokenCount = true;
        pushUsage(ts, currentModel, p.info.last_token_usage);
      }
    } else if (obj.type === 'token_usage_record' && !fileSawTokenCount && p.usage) {
      pushUsage(ts, typeof p.model === 'string' ? p.model : currentModel, p.usage);
    }
  }

  const resolvedFirstTs = firstTs ?? st.mtimeMs;
  const summary = buildCodexDiskSummary(
    st.mtimeMs,
    st.size,
    sessionId,
    resolvedFirstTs,
    events,
    latestRateLimitsTs,
    latestRateLimits,
  );

  const parsed: CachedCodexFile = {
    mtimeMs: st.mtimeMs,
    size: st.size,
    sessionId,
    events,
    latestRateLimitsTs,
    latestRateLimits,
    firstTs: resolvedFirstTs,
    summary,
  };
  fileCache.set(file, parsed);
  return parsed;
}

export class CodexAdapter implements ProviderAdapter {
  readonly id = 'openai' as const;
  readonly displayName = 'Codex';
  readonly poolType = 'shared' as const;
  readonly syncCapability = 'auto' as const;

  getDefaultPaths(): string[] {
    const base = path.join(os.homedir(), '.codex');
    return [path.join(base, 'sessions'), path.join(base, 'archived_sessions')];
  }

  async scan(ctx: ProviderAdapterContext): Promise<LocalAdapterScanResult> {
    const defaultPaths = this.getDefaultPaths();
    const scanRoots = ctx.customPath ? [ctx.customPath] : defaultPaths;
    const pathsChecked = ctx.customPath ? [ctx.customPath, ...defaultPaths] : defaultPaths;

    const files: string[] = [];
    let matchedPath: string | null = null;
    for (const root of scanRoots) {
      if (fs.existsSync(root)) {
        if (!matchedPath) matchedPath = root;
        files.push(...walkFilesByExt(root, '.jsonl', 0, 5, 1500));
      }
    }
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
    let latestRateLimitsTs = -1;
    let latestRateLimits: CodexRateLimits | null = null;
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
          const parsed = parseCodexFile(file, st);
          summary = parsed.summary;
          setDiskCacheEntry(file, summary);
        }

        const cachedRateLimits = summary.latestRateLimits as CodexRateLimits | null | undefined;
        const cachedRateLimitsTs =
          typeof summary.latestRateLimitsTs === 'number' ? summary.latestRateLimitsTs : -1;
        if (cachedRateLimits && cachedRateLimitsTs >= latestRateLimitsTs) {
          latestRateLimitsTs = cachedRateLimitsTs;
          latestRateLimits = cachedRateLimits;
        }

        allSessionsLifetime.add(summary.sessionId);
        if (summary.firstTs !== null) {
          const startKey = toLocalDateKey(summary.firstTs);
          if (!dailySessionSets.has(startKey)) dailySessionSets.set(startKey, new Set());
          dailySessionSets.get(startKey)!.add(summary.sessionId);
          if (!historyMap.has(startKey)) {
            historyMap.set(startKey, { date: startKey, tokens: 0, sessions: 0, apiValueUsd: 0 });
          }
          if (summary.firstTs >= window7dStart) {
            allSessions7d.add(summary.sessionId);
          }
        }

        addTokenBreakdown(tokensLifetime, summary.tokensLifetime);
        let dominantModel = 'codex-default';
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

          if (!dailySessionSets.has(dateKey)) dailySessionSets.set(dateKey, new Set());
          dailySessionSets.get(dateKey)!.add(summary.sessionId);

          const day7 = daily7dMap.get(dateKey);
          if (day7) {
            day7.tokens += bucket.tokens;
            day7.apiValueUsd = Number((day7.apiValueUsd + cost).toFixed(4));
          }

          if (dateKey >= window7dStartKey) {
            allSessions7d.add(summary.sessionId);
            addTokenBreakdown(tokens7d, breakdown);
            apiValue7dUsd += cost;
          }
        }

        if (summary.lastTs !== null && (lastActivityMs === null || summary.lastTs > lastActivityMs)) {
          if (summary.tokensLifetime.total > 0) {
            lastActivityMs = summary.lastTs;
          }
        }
        continue;
      }

      const parsed = parseCodexFile(file, st);

      if (parsed.latestRateLimits && parsed.latestRateLimitsTs >= latestRateLimitsTs) {
        latestRateLimitsTs = parsed.latestRateLimitsTs;
        latestRateLimits = parsed.latestRateLimits;
      }

      // Count every session file even if token usage wasn't emitted
      allSessionsLifetime.add(parsed.sessionId);
      if (parsed.firstTs !== null) {
        const startKey = toLocalDateKey(parsed.firstTs);
        if (!dailySessionSets.has(startKey)) dailySessionSets.set(startKey, new Set());
        dailySessionSets.get(startKey)!.add(parsed.sessionId);
        if (!historyMap.has(startKey)) {
          historyMap.set(startKey, { date: startKey, tokens: 0, sessions: 0, apiValueUsd: 0 });
        }
        if (parsed.firstTs >= window7dStart) {
          allSessions7d.add(parsed.sessionId);
        }
      }

      for (const ev of parsed.events) {
        const breakdown = {
          input: ev.input,
          output: ev.output,
          cacheRead: ev.cacheRead,
          cacheWrite: ev.cacheWrite,
          total: ev.total,
        };
        const cost = estimateApiCostUsd(breakdown, ev.model, this.id, ctx.pricing);
        const dateKey = toLocalDateKey(ev.ts);

        let histDay = historyMap.get(dateKey);
        if (!histDay) {
          histDay = { date: dateKey, tokens: 0, sessions: 0, apiValueUsd: 0 };
          historyMap.set(dateKey, histDay);
        }
        histDay.tokens += ev.total;
        histDay.apiValueUsd = Number((histDay.apiValueUsd + cost).toFixed(4));

        if (!dailySessionSets.has(dateKey)) dailySessionSets.set(dateKey, new Set());
        dailySessionSets.get(dateKey)!.add(ev.sessionId);
        addTokenBreakdown(tokensLifetime, breakdown);
        modelCounts.set(ev.model, (modelCounts.get(ev.model) ?? 0) + ev.total);

        const day7 = daily7dMap.get(dateKey);
        if (day7) {
          day7.tokens += ev.total;
          day7.apiValueUsd = Number((day7.apiValueUsd + cost).toFixed(4));
        }

        if (ev.ts >= window7dStart) {
          allSessions7d.add(ev.sessionId);
          addTokenBreakdown(tokens7d, breakdown);
          apiValue7dUsd += cost;
        }

        if (ev.ts >= window5hStart) {
          addTokenBreakdown(tokens5h, breakdown);
          apiValue5hUsd += cost;
          events5h.push({ ts: ev.ts, tokens: ev.total });
        }

        if (lastActivityMs === null || ev.ts > lastActivityMs) {
          lastActivityMs = ev.ts;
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

    let exactFiveHour: QuotaWindowState | null = null;
    let exactWeekly: QuotaWindowState | null = null;
    let exactCredits: { balanceUsd: number | null; hasCredits: boolean } | null = null;
    let planType: string | null = null;

    if (latestRateLimits) {
      planType = latestRateLimits.plan_type ?? null;
      if (latestRateLimits.primary && typeof latestRateLimits.primary.used_percent === 'number') {
        const resetsAtMs =
          typeof latestRateLimits.primary.resets_at === 'number'
            ? latestRateLimits.primary.resets_at * 1000
            : null;
        const alreadyReset = resetsAtMs !== null && resetsAtMs <= ctx.nowMs;
        exactFiveHour = {
          usedPercent: alreadyReset ? 0 : Math.min(100, Math.max(0, latestRateLimits.primary.used_percent)),
          resetsAt: alreadyReset || resetsAtMs === null ? null : new Date(resetsAtMs).toISOString(),
          estimatedQuotaUsd: null,
          windowMinutes: latestRateLimits.primary.window_minutes ?? 300,
        };
      }
      if (latestRateLimits.secondary && typeof latestRateLimits.secondary.used_percent === 'number') {
        const resetsAtMs =
          typeof latestRateLimits.secondary.resets_at === 'number'
            ? latestRateLimits.secondary.resets_at * 1000
            : null;
        const alreadyReset = resetsAtMs !== null && resetsAtMs <= ctx.nowMs;
        exactWeekly = {
          usedPercent: alreadyReset ? 0 : Math.min(100, Math.max(0, latestRateLimits.secondary.used_percent)),
          resetsAt: alreadyReset || resetsAtMs === null ? null : new Date(resetsAtMs).toISOString(),
          estimatedQuotaUsd: null,
          windowMinutes: latestRateLimits.secondary.window_minutes ?? 10080,
        };
      }
      if (latestRateLimits.credits) {
        const rawBal = latestRateLimits.credits.balance;
        const parsedBal =
          typeof rawBal === 'number'
            ? rawBal
            : typeof rawBal === 'string'
              ? Number.parseFloat(rawBal)
              : NaN;
        exactCredits = {
          hasCredits: Boolean(latestRateLimits.credits.has_credits),
          balanceUsd: Number.isFinite(parsedBal) ? parsedBal : null,
        };
      }
    }

    const detected = matchedPath !== null && (files.length > 0 || exactFiveHour !== null);
    const hasExactQuota = exactFiveHour !== null;
    const estimatedWindowResetsAt =
      oldestIn5hMs !== null ? new Date(oldestIn5hMs + FIVE_HOURS_MS).toISOString() : null;

    return {
      providerId: this.id,
      detected,
      syncCapability: hasExactQuota ? 'auto' : 'hybrid',
      pathsChecked,
      matchedPath,
      filesScanned: files.length,
      sessionCount7d: allSessions7d.size,
      sessionCountLifetime: allSessionsLifetime.size,
      lastActivityAt: lastActivityMs !== null ? new Date(lastActivityMs).toISOString() : null,
      planType,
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
      exactCredits,
      exactSubQuotas: null,
      daily7d: [...daily7dMap.values()],
      dailyHistory: buildSortedDailyHistory(historyMap),
      topModel,
      note: hasExactQuota
        ? 'Exact 5h & weekly limits auto-synced from local Codex rollout logs.'
        : detected
          ? 'Token activity scanned from local Codex logs. Run a Codex turn to record exact rate_limits.'
          : 'No local Codex session logs found under ~/.codex.',
    };
  }
}
