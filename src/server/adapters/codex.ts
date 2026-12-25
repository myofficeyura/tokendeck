import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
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
  computeSparklineAndBurn,
  createEmptyDaily7d,
  EIGHT_DAYS_MS,
  FIVE_HOURS_MS,
  safeReadTextLines,
  toLocalDateKey,
  walkFilesByExt,
} from './utils.js';

interface CodexRateLimits {
  primary?: { used_percent?: number; window_minutes?: number; resets_at?: number | null } | null;
  secondary?: { used_percent?: number; window_minutes?: number; resets_at?: number | null } | null;
  credits?: { has_credits?: boolean; unlimited?: boolean; balance?: string | number | null } | null;
  plan_type?: string | null;
}

export class CodexAdapter implements ProviderAdapter {
  readonly id = 'openai' as const;
  readonly displayName = 'Codex';
  readonly poolType = 'shared' as const;
  readonly syncCapability = 'hybrid' as const;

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
        const found = walkFilesByExt(root, '.jsonl', ctx.nowMs - EIGHT_DAYS_MS, 5, 250);
        files.push(...found);
      }
    }

    const dailyMap = new Map(createEmptyDaily7d(ctx.nowMs).map((d) => [d.date, d]));
    const dailySessionSets = new Map<string, Set<string>>();
    const allSessions7d = new Set<string>();
    const modelCounts = new Map<string, number>();

    const tokens5h = emptyTokenBreakdown();
    const tokens7d = emptyTokenBreakdown();
    let apiValue5hUsd = 0;
    let apiValue7dUsd = 0;
    const events5h: Array<{ ts: number; tokens: number }> = [];

    let lastActivityMs: number | null = null;
    let latestRateLimitsTs = -1;
    let latestRateLimits: CodexRateLimits | null = null;
    const window5hStart = ctx.nowMs - FIVE_HOURS_MS;

    for (const file of files) {
      const sessionId = path.basename(file, '.jsonl');
      const lines = safeReadTextLines(file);
      let currentModel = 'codex-default';
      let fileSawTokenCount = false;

      const recordUsage = (
        ts: number,
        model: string,
        raw: {
          input_tokens?: number;
          cached_input_tokens?: number;
          cache_write_input_tokens?: number;
          output_tokens?: number;
          reasoning_output_tokens?: number;
          total_tokens?: number;
        },
      ) => {
        const totalInput = Math.max(0, raw.input_tokens ?? 0);
        const cacheRead = Math.min(totalInput, Math.max(0, raw.cached_input_tokens ?? 0));
        const cacheWrite = Math.max(0, raw.cache_write_input_tokens ?? 0);
        const uncachedInput = Math.max(0, totalInput - cacheRead);
        const output = Math.max(0, raw.output_tokens ?? 0);
        const total = Math.max(0, raw.total_tokens ?? uncachedInput + cacheRead + cacheWrite + output);
        if (total === 0) return;

        const breakdown = {
          input: uncachedInput,
          output,
          cacheRead,
          cacheWrite,
          total,
        };
        const cost = estimateApiCostUsd(breakdown, model, this.id, ctx.pricing);

        const dateKey = toLocalDateKey(ts);
        const day = dailyMap.get(dateKey);
        if (day) {
          day.tokens += total;
          day.apiValueUsd = Number((day.apiValueUsd + cost).toFixed(4));
          if (!dailySessionSets.has(dateKey)) dailySessionSets.set(dateKey, new Set());
          dailySessionSets.get(dateKey)!.add(sessionId);
          allSessions7d.add(sessionId);

          addTokenBreakdown(tokens7d, breakdown);
          apiValue7dUsd += cost;
          modelCounts.set(model, (modelCounts.get(model) ?? 0) + total);
        }

        if (ts >= window5hStart) {
          addTokenBreakdown(tokens5h, breakdown);
          apiValue5hUsd += cost;
          events5h.push({ ts, tokens: total });
        }

        if (lastActivityMs === null || ts > lastActivityMs) {
          lastActivityMs = ts;
        }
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
            info?: {
              last_token_usage?: Record<string, number>;
            };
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

        if (obj.type === 'event_msg' && p.type === 'token_count') {
          if (p.rate_limits && ts >= latestRateLimitsTs) {
            latestRateLimitsTs = ts;
            latestRateLimits = p.rate_limits;
          }
          if (ts >= ctx.nowMs - EIGHT_DAYS_MS && p.info?.last_token_usage) {
            fileSawTokenCount = true;
            recordUsage(ts, currentModel, p.info.last_token_usage);
          }
        } else if (
          obj.type === 'token_usage_record' &&
          !fileSawTokenCount &&
          ts >= ctx.nowMs - EIGHT_DAYS_MS &&
          p.usage
        ) {
          recordUsage(ts, typeof p.model === 'string' ? p.model : currentModel, p.usage);
        }
      }
    }

    for (const [dateKey, day] of dailyMap.entries()) {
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

    // Parse exact rate_limits if present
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

    const estimatedFiveHour =
      !hasExactQuota && detected
        ? {
            usedPercent:
              tokens5h.total === 0
                ? 0
                : Math.min(100, Math.max(1, Math.round((apiValue5hUsd / 15) * 100))),
            resetsAt: tokens5h.total === 0 ? null : estimatedWindowResetsAt,
            estimatedQuotaUsd: 15,
            windowMinutes: 300,
          }
        : null;

    const estimatedWeekly =
      !exactWeekly && detected
        ? {
            usedPercent:
              tokens7d.total === 0
                ? 0
                : Math.min(100, Math.max(1, Math.round((apiValue7dUsd / 150) * 100))),
            resetsAt: null,
            estimatedQuotaUsd: 150,
            windowMinutes: 10080,
          }
        : null;

    return {
      providerId: this.id,
      detected,
      syncCapability: hasExactQuota ? 'auto' : 'hybrid',
      pathsChecked,
      matchedPath,
      filesScanned: files.length,
      sessionCount7d: allSessions7d.size,
      lastActivityAt: lastActivityMs !== null ? new Date(lastActivityMs).toISOString() : null,
      planType,
      tokens5h,
      tokens7d,
      apiValue5hUsd: Number(apiValue5hUsd.toFixed(2)),
      apiValue7dUsd: Number(apiValue7dUsd.toFixed(2)),
      sparkline5h,
      burnRateTokensPerHour,
      estimatedWindowResetsAt,
      exactFiveHour,
      exactWeekly,
      exactCredits,
      exactSubQuotas: null,
      estimatedFiveHour,
      estimatedWeekly,
      estimatedSubQuotas: null,
      daily7d: [...dailyMap.values()],
      topModel,
      note: hasExactQuota
        ? 'Rate limits, reset timers & token activity auto-synced from local Codex rollout logs.'
        : detected
          ? 'Auto-estimated from local Codex logs. Paste /usage anytime to calibrate exact %.'
          : 'No local Codex session logs found under ~/.codex.',
    };
  }
}
