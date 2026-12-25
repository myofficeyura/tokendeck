import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  LocalAdapterScanResult,
  ProviderAdapter,
  ProviderAdapterContext,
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

export class ClaudeAdapter implements ProviderAdapter {
  readonly id = 'anthropic' as const;
  readonly displayName = 'Claude';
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

    const files = dirExists
      ? walkFilesByExt(targetDir, '.jsonl', ctx.nowMs - EIGHT_DAYS_MS, 4, 300)
      : [];

    const dedupedByMsgId = new Map<string, ParsedTurn>();
    const unkeyedTurns: ParsedTurn[] = [];
    const dailyMap = new Map(createEmptyDaily7d(ctx.nowMs).map((d) => [d.date, d]));
    const dailySessionSets = new Map<string, Set<string>>();
    const allSessions7d = new Set<string>();
    const modelCounts = new Map<string, number>();

    let lastActivityMs: number | null = null;

    for (const file of files) {
      const fallbackSession = path.basename(file, '.jsonl');
      const lines = safeReadTextLines(file);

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
        if (!Number.isFinite(ts) || ts < ctx.nowMs - EIGHT_DAYS_MS) continue;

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
          unkeyedTurns.push(turn);
        }
      }
    }

    const tokens5h = emptyTokenBreakdown();
    const tokens7d = emptyTokenBreakdown();
    let apiValue5hUsd = 0;
    let apiValue7dUsd = 0;
    const events5h: Array<{ ts: number; tokens: number }> = [];

    const allTurns = [...dedupedByMsgId.values(), ...unkeyedTurns];
    const window5hStart = ctx.nowMs - FIVE_HOURS_MS;

    for (const turn of allTurns) {
      const dateKey = toLocalDateKey(turn.ts);
      const dayBucket = dailyMap.get(dateKey);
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

      if (dayBucket) {
        dayBucket.tokens += turn.total;
        dayBucket.apiValueUsd = Number((dayBucket.apiValueUsd + cost).toFixed(4));
        if (!dailySessionSets.has(dateKey)) dailySessionSets.set(dateKey, new Set());
        dailySessionSets.get(dateKey)!.add(turn.sessionId);
        allSessions7d.add(turn.sessionId);

        addTokenBreakdown(tokens7d, turn);
        apiValue7dUsd += cost;
        modelCounts.set(turn.model, (modelCounts.get(turn.model) ?? 0) + turn.total);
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

    const detected = dirExists && (files.length > 0 || allTurns.length > 0);
    const estimatedWindowResetsAt =
      oldestIn5hMs !== null ? new Date(oldestIn5hMs + FIVE_HOURS_MS).toISOString() : null;

    // Zero-config baseline estimation against Pro API-equivalent budgets ($18/5h, $180/wk).
    // Scaled automatically for Max plans in dashboard.ts when configured.
    const estimatedFiveHour = detected
      ? {
          usedPercent:
            tokens5h.total === 0
              ? 0
              : Math.min(100, Math.max(1, Math.round((apiValue5hUsd / 18) * 100))),
          resetsAt: tokens5h.total === 0 ? null : estimatedWindowResetsAt,
          estimatedQuotaUsd: 18,
          windowMinutes: 300,
        }
      : null;

    const estimatedWeekly = detected
      ? {
          usedPercent:
            tokens7d.total === 0
              ? 0
              : Math.min(100, Math.max(1, Math.round((apiValue7dUsd / 180) * 100))),
          resetsAt: null,
          estimatedQuotaUsd: 180,
          windowMinutes: 10080,
        }
      : null;

    return {
      providerId: this.id,
      detected,
      syncCapability: this.syncCapability,
      pathsChecked,
      matchedPath: dirExists ? targetDir : null,
      filesScanned: files.length,
      sessionCount7d: allSessions7d.size,
      lastActivityAt: lastActivityMs !== null ? new Date(lastActivityMs).toISOString() : null,
      planType: null,
      tokens5h,
      tokens7d,
      apiValue5hUsd: Number(apiValue5hUsd.toFixed(2)),
      apiValue7dUsd: Number(apiValue7dUsd.toFixed(2)),
      sparkline5h,
      burnRateTokensPerHour,
      estimatedWindowResetsAt,
      exactFiveHour: null,
      exactWeekly: null,
      exactCredits: null,
      exactSubQuotas: null,
      estimatedFiveHour,
      estimatedWeekly,
      estimatedSubQuotas: null,
      daily7d: [...dailyMap.values()],
      topModel,
      note: detected
        ? 'Auto-estimated from local Claude Code JSONL logs. Paste /usage anytime to calibrate exact %.'
        : 'No local Claude Code logs found at ~/.claude/projects.',
    };
  }
}
