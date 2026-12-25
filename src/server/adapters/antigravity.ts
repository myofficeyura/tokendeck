import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  LocalAdapterScanResult,
  ProviderAdapter,
  ProviderAdapterContext,
} from '../../shared/types.js';
import { emptyTokenBreakdown } from '../../shared/pricing.js';
import {
  createEmptyDaily7d,
  EIGHT_DAYS_MS,
  FIVE_HOURS_MS,
  toLocalDateKey,
} from './utils.js';

interface AntigravitySnapshotFile {
  gemini?: { usedPercent?: number; resetsAt?: string | null };
  claudeGpt?: { usedPercent?: number; resetsAt?: string | null };
  weeklyUsedPercent?: number | null;
  creditsUsd?: number | null;
}

export class AntigravityAdapter implements ProviderAdapter {
  readonly id = 'antigravity' as const;
  readonly displayName = 'Antigravity';
  readonly poolType = 'independent' as const;
  readonly syncCapability = 'hybrid' as const;

  getDefaultPaths(): string[] {
    return [path.join(os.homedir(), '.gemini', 'antigravity')];
  }

  async scan(ctx: ProviderAdapterContext): Promise<LocalAdapterScanResult> {
    const defaultPaths = this.getDefaultPaths();
    const pathsChecked = ctx.customPath ? [ctx.customPath, ...defaultPaths] : defaultPaths;
    const baseDir =
      ctx.customPath && fs.existsSync(ctx.customPath) && fs.statSync(ctx.customPath).isDirectory()
        ? ctx.customPath
        : defaultPaths[0];
    const dirExists = fs.existsSync(baseDir);

    const dailyMap = new Map(createEmptyDaily7d(ctx.nowMs).map((d) => [d.date, d]));
    const sparkline5h = new Array<number>(10).fill(0);
    const window5hStart = ctx.nowMs - FIVE_HOURS_MS;
    const bucketMs = FIVE_HOURS_MS / 10;

    let itemsScanned = 0;
    let sessionCount7d = 0;
    let sessions5h = 0;
    let oldest5hMs: number | null = null;
    let lastActivityMs: number | null = null;

    // Inspect local Antigravity conversation & brain activity by mtime (read-only metadata)
    const activityDirs = [path.join(baseDir, 'conversations'), path.join(baseDir, 'brain')];
    const seenIds = new Set<string>();
    for (const subDir of activityDirs) {
      try {
        if (!fs.existsSync(subDir)) continue;
        const entries = fs.readdirSync(subDir, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = path.join(subDir, entry.name);
          try {
            const st = fs.statSync(fullPath);
            itemsScanned++;
            if (st.mtimeMs < ctx.nowMs - EIGHT_DAYS_MS) continue;
            const idKey = entry.name.replace(/\.[^.]+$/, '');
            if (seenIds.has(idKey)) continue;
            seenIds.add(idKey);

            const dateKey = toLocalDateKey(st.mtimeMs);
            const day = dailyMap.get(dateKey);
            if (day) {
              day.sessions += 1;
              sessionCount7d += 1;
            }
            if (st.mtimeMs >= window5hStart && st.mtimeMs <= ctx.nowMs + 60_000) {
              const idx = Math.min(9, Math.floor((st.mtimeMs - window5hStart) / bucketMs));
              sparkline5h[idx] += 1;
              sessions5h += 1;
              if (oldest5hMs === null || st.mtimeMs < oldest5hMs) {
                oldest5hMs = st.mtimeMs;
              }
            }
            if (lastActivityMs === null || st.mtimeMs > lastActivityMs) {
              lastActivityMs = st.mtimeMs;
            }
          } catch {
            // Skip inaccessible entries
          }
        }
      } catch {
        // Skip inaccessible directories
      }
    }

    // Optional local quota snapshot JSON file (user-provided or placed at ~/.gemini/antigravity/quota_snapshot.json)
    const snapshotCandidates = [
      ...(ctx.customPath && ctx.customPath.endsWith('.json') ? [ctx.customPath] : []),
      path.join(baseDir, 'quota_snapshot.json'),
    ];

    let snapshot: AntigravitySnapshotFile | null = null;
    for (const candidate of snapshotCandidates) {
      try {
        if (fs.existsSync(candidate)) {
          const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as AntigravitySnapshotFile;
          if (parsed && typeof parsed === 'object') {
            snapshot = parsed;
            break;
          }
        }
      } catch {
        // Ignore malformed snapshot JSON
      }
    }

    const exactSubQuotas = [
      {
        id: 'gemini',
        label: 'Gemini Models',
        usedPercent:
          typeof snapshot?.gemini?.usedPercent === 'number'
            ? Math.min(100, Math.max(0, snapshot.gemini.usedPercent))
            : null,
        resetsAt: snapshot?.gemini?.resetsAt ?? null,
      },
      {
        id: 'claude_gpt',
        label: 'Claude / GPT Models',
        usedPercent:
          typeof snapshot?.claudeGpt?.usedPercent === 'number'
            ? Math.min(100, Math.max(0, snapshot.claudeGpt.usedPercent))
            : null,
        resetsAt: snapshot?.claudeGpt?.resetsAt ?? null,
      },
    ];

    const hasSnapshot = snapshot !== null;
    const detected = dirExists || hasSnapshot;
    const estResetIso = oldest5hMs !== null ? new Date(oldest5hMs + FIVE_HOURS_MS).toISOString() : null;

    const estimatedSubQuotas =
      !hasSnapshot && dirExists
        ? [
            {
              id: 'gemini',
              label: 'Gemini Models',
              usedPercent: sessions5h === 0 ? 0 : Math.min(95, Math.round((sessions5h / 8) * 100)),
              resetsAt: sessions5h === 0 ? null : estResetIso,
            },
            {
              id: 'claude_gpt',
              label: 'Claude / GPT Models',
              usedPercent: sessions5h === 0 ? 0 : Math.min(95, Math.round((sessions5h / 12) * 100)),
              resetsAt: sessions5h === 0 ? null : estResetIso,
            },
          ]
        : null;

    const estimatedWeekly =
      !hasSnapshot && dirExists
        ? {
            usedPercent:
              sessionCount7d === 0 ? 0 : Math.min(100, Math.round((sessionCount7d / 50) * 100)),
            resetsAt: null,
            estimatedQuotaUsd: 20,
            windowMinutes: 10080,
          }
        : null;

    return {
      providerId: this.id,
      detected,
      syncCapability: hasSnapshot ? 'auto' : dirExists ? 'hybrid' : 'manual',
      pathsChecked,
      matchedPath: dirExists ? baseDir : hasSnapshot ? snapshotCandidates[0] : null,
      filesScanned: itemsScanned,
      sessionCount7d,
      lastActivityAt: lastActivityMs !== null ? new Date(lastActivityMs).toISOString() : null,
      planType: null,
      tokens5h: emptyTokenBreakdown(),
      tokens7d: emptyTokenBreakdown(),
      apiValue5hUsd: 0,
      apiValue7dUsd: 0,
      sparkline5h,
      burnRateTokensPerHour: 0,
      estimatedWindowResetsAt: estResetIso,
      exactFiveHour: null,
      exactWeekly:
        typeof snapshot?.weeklyUsedPercent === 'number'
          ? {
              usedPercent: Math.min(100, Math.max(0, snapshot.weeklyUsedPercent)),
              resetsAt: null,
              estimatedQuotaUsd: null,
              windowMinutes: 10080,
            }
          : null,
      exactCredits:
        typeof snapshot?.creditsUsd === 'number'
          ? { balanceUsd: snapshot.creditsUsd, hasCredits: snapshot.creditsUsd > 0 }
          : null,
      exactSubQuotas,
      estimatedFiveHour: null,
      estimatedWeekly,
      estimatedSubQuotas,
      daily7d: [...dailyMap.values()],
      topModel: null,
      note: hasSnapshot
        ? 'Loaded dual sub-quotas from local Antigravity quota snapshot.'
        : dirExists
          ? 'Auto-estimated from ~/.gemini/antigravity session activity. Paste exact % anytime to calibrate.'
          : 'No local ~/.gemini/antigravity folder found. Paste or tap to calibrate.',
    };
  }
}
