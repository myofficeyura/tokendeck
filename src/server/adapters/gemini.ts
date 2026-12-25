import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  LocalAdapterScanResult,
  ProviderAdapter,
  ProviderAdapterContext,
} from '../../shared/types.js';
import { emptyTokenBreakdown } from '../../shared/pricing.js';
import { createEmptyDaily7d } from './utils.js';

interface GeminiCustomSnapshot {
  fiveHourUsedPercent?: number;
  fiveHourResetsAt?: string | null;
  weeklyUsedPercent?: number;
  weeklyResetsAt?: string | null;
  creditsUsd?: number;
}

export class GeminiAdapter implements ProviderAdapter {
  readonly id = 'gemini' as const;
  readonly displayName = 'Gemini';
  readonly poolType = 'independent' as const;
  readonly syncCapability = 'manual' as const;

  getDefaultPaths(): string[] {
    return [path.join(os.homedir(), '.tokendeck', 'gemini_quota.json')];
  }

  async scan(ctx: ProviderAdapterContext): Promise<LocalAdapterScanResult> {
    const defaultPaths = this.getDefaultPaths();
    const candidates = ctx.customPath ? [ctx.customPath, ...defaultPaths] : defaultPaths;

    let snapshot: GeminiCustomSnapshot | null = null;
    let matchedPath: string | null = null;

    for (const candidate of candidates) {
      try {
        if (candidate && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as GeminiCustomSnapshot;
          if (parsed && typeof parsed === 'object') {
            snapshot = parsed;
            matchedPath = candidate;
            break;
          }
        }
      } catch {
        // Ignore invalid/unreadable JSON
      }
    }

    return {
      providerId: this.id,
      detected: snapshot !== null,
      syncCapability: snapshot ? 'hybrid' : 'manual',
      pathsChecked: candidates,
      matchedPath,
      filesScanned: snapshot ? 1 : 0,
      sessionCount7d: 0,
      lastActivityAt: null,
      planType: null,
      tokens5h: emptyTokenBreakdown(),
      tokens7d: emptyTokenBreakdown(),
      apiValue5hUsd: 0,
      apiValue7dUsd: 0,
      sparkline5h: new Array<number>(10).fill(0),
      burnRateTokensPerHour: 0,
      estimatedWindowResetsAt: null,
      exactFiveHour:
        typeof snapshot?.fiveHourUsedPercent === 'number'
          ? {
              usedPercent: Math.min(100, Math.max(0, snapshot.fiveHourUsedPercent)),
              resetsAt: snapshot.fiveHourResetsAt ?? null,
              estimatedQuotaUsd: null,
              windowMinutes: 300,
            }
          : null,
      exactWeekly:
        typeof snapshot?.weeklyUsedPercent === 'number'
          ? {
              usedPercent: Math.min(100, Math.max(0, snapshot.weeklyUsedPercent)),
              resetsAt: snapshot.weeklyResetsAt ?? null,
              estimatedQuotaUsd: null,
              windowMinutes: 10080,
            }
          : null,
      exactCredits:
        typeof snapshot?.creditsUsd === 'number'
          ? { balanceUsd: snapshot.creditsUsd, hasCredits: snapshot.creditsUsd > 0 }
          : null,
      exactSubQuotas: null,
      estimatedFiveHour: null,
      estimatedWeekly: null,
      estimatedSubQuotas: null,
      daily7d: createEmptyDaily7d(ctx.nowMs),
      topModel: null,
      note: snapshot
        ? 'Loaded standalone Gemini quota from local JSON snapshot.'
        : 'Standalone Gemini web usage has no official local quota file. Use 1-click Manual Sync.',
    };
  }
}
