import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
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

const execFileAsync = promisify(execFile);

interface AgyBucket {
  id?: string;
  name?: string;
  window?: string;
  remaining_fraction?: number;
  reset_time?: string | null;
}

interface AgyGroup {
  name?: string;
  buckets?: AgyBucket[];
}

interface AgyUsageOutput {
  status?: string;
  command?: {
    data?: {
      groups?: AgyGroup[];
    };
  };
}

interface AntigravitySnapshotFile {
  gemini?: { usedPercent?: number; resetsAt?: string | null };
  claudeGpt?: { usedPercent?: number; resetsAt?: string | null };
  weeklyUsedPercent?: number | null;
  creditsUsd?: number | null;
}

function fractionToUsedPercent(fraction: number | undefined): number | null {
  if (typeof fraction !== 'number' || !Number.isFinite(fraction)) return null;
  return Math.min(100, Math.max(0, Math.round((1 - fraction) * 100)));
}

async function fetchAgyUsage(): Promise<{
  subQuotas: Array<{
    id: string;
    label: string;
    usedPercent: number | null;
    resetsAt: string | null;
    weeklyUsedPercent: number | null;
    weeklyResetsAt: string | null;
  }>;
  maxWeeklyUsed: number | null;
  maxWeeklyReset: string | null;
} | null> {
  const bin = process.platform === 'win32' ? 'agy.exe' : 'agy';
  try {
    const { stdout } = await execFileAsync(bin, ['usage', '--json'], {
      timeout: 8000,
      windowsHide: true,
      maxBuffer: 2 * 1024 * 1024,
    });
    const parsed = JSON.parse(stdout) as AgyUsageOutput;
    const groups = parsed?.command?.data?.groups;
    if (!Array.isArray(groups) || groups.length === 0) return null;

    const subQuotas: Array<{
      id: string;
      label: string;
      usedPercent: number | null;
      resetsAt: string | null;
      weeklyUsedPercent: number | null;
      weeklyResetsAt: string | null;
    }> = [];

    let maxWeeklyUsed: number | null = null;
    let maxWeeklyReset: string | null = null;

    for (const group of groups) {
      const name = group.name ?? '';
      const isGemini = /gemini/i.test(name);
      const isClaudeGpt = /claude|gpt/i.test(name);
      if (!isGemini && !isClaudeGpt) continue;

      const buckets = Array.isArray(group.buckets) ? group.buckets : [];
      const b5h = buckets.find((b) => b.window === '5h' || /five\s*hour|5h/i.test(b.name ?? ''));
      const bWk = buckets.find((b) => b.window === 'weekly' || /weekly/i.test(b.name ?? ''));

      const used5h = fractionToUsedPercent(b5h?.remaining_fraction);
      const usedWk = fractionToUsedPercent(bWk?.remaining_fraction);

      if (usedWk !== null && (maxWeeklyUsed === null || usedWk > maxWeeklyUsed)) {
        maxWeeklyUsed = usedWk;
        maxWeeklyReset = bWk?.reset_time ?? null;
      }

      subQuotas.push({
        id: isGemini ? 'gemini' : 'claude_gpt',
        label: isGemini ? 'Gemini Models' : 'Claude / GPT Models',
        usedPercent: used5h,
        resetsAt: b5h?.reset_time ?? null,
        weeklyUsedPercent: usedWk,
        weeklyResetsAt: bWk?.reset_time ?? null,
      });
    }

    if (subQuotas.length === 0) return null;
    // Keep stable order: Gemini first, then Claude/GPT
    subQuotas.sort((a, b) => (a.id === 'gemini' ? -1 : b.id === 'gemini' ? 1 : 0));
    return { subQuotas, maxWeeklyUsed, maxWeeklyReset };
  } catch {
    return null;
  }
}

export class AntigravityAdapter implements ProviderAdapter {
  readonly id = 'antigravity' as const;
  readonly displayName = 'Antigravity';
  readonly poolType = 'independent' as const;
  readonly syncCapability = 'auto' as const;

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
    let lastActivityMs: number | null = null;

    // Inspect local Antigravity conversation & brain activity by mtime (heatmap & sparkline only)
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

    // 1. Primary official source: `agy usage --json`
    const agyLive = await fetchAgyUsage();

    // 2. Optional user-supplied local JSON snapshot fallback
    const snapshotCandidates = [
      ...(ctx.customPath && ctx.customPath.endsWith('.json') ? [ctx.customPath] : []),
      path.join(baseDir, 'quota_snapshot.json'),
    ];
    let snapshot: AntigravitySnapshotFile | null = null;
    if (!agyLive) {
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
          // Ignore invalid JSON
        }
      }
    }

    const exactSubQuotas = agyLive
      ? agyLive.subQuotas
      : snapshot
        ? [
            {
              id: 'gemini',
              label: 'Gemini Models',
              usedPercent:
                typeof snapshot.gemini?.usedPercent === 'number'
                  ? Math.min(100, Math.max(0, snapshot.gemini.usedPercent))
                  : null,
              resetsAt: snapshot.gemini?.resetsAt ?? null,
              weeklyUsedPercent: null,
              weeklyResetsAt: null,
            },
            {
              id: 'claude_gpt',
              label: 'Claude / GPT Models',
              usedPercent:
                typeof snapshot.claudeGpt?.usedPercent === 'number'
                  ? Math.min(100, Math.max(0, snapshot.claudeGpt.usedPercent))
                  : null,
              resetsAt: snapshot.claudeGpt?.resetsAt ?? null,
              weeklyUsedPercent: null,
              weeklyResetsAt: null,
            },
          ]
        : [
            { id: 'gemini', label: 'Gemini Models', usedPercent: null, resetsAt: null, weeklyUsedPercent: null, weeklyResetsAt: null },
            { id: 'claude_gpt', label: 'Claude / GPT Models', usedPercent: null, resetsAt: null, weeklyUsedPercent: null, weeklyResetsAt: null },
          ];

    const exactWeekly = agyLive && agyLive.maxWeeklyUsed !== null
      ? {
          usedPercent: agyLive.maxWeeklyUsed,
          resetsAt: agyLive.maxWeeklyReset,
          estimatedQuotaUsd: null,
          windowMinutes: 10080,
        }
      : typeof snapshot?.weeklyUsedPercent === 'number'
        ? {
            usedPercent: Math.min(100, Math.max(0, snapshot.weeklyUsedPercent)),
            resetsAt: null,
            estimatedQuotaUsd: null,
            windowMinutes: 10080,
          }
        : null;

    const exactCredits =
      typeof snapshot?.creditsUsd === 'number'
        ? { balanceUsd: snapshot.creditsUsd, hasCredits: snapshot.creditsUsd > 0 }
        : null;

    const hasExactQuota = Boolean(agyLive || snapshot);
    const detected = hasExactQuota || dirExists;

    return {
      providerId: this.id,
      detected,
      syncCapability: hasExactQuota ? 'auto' : dirExists ? 'hybrid' : 'manual',
      pathsChecked,
      matchedPath: dirExists ? baseDir : agyLive ? 'agy usage --json' : null,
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
      estimatedWindowResetsAt: null,
      exactFiveHour: null,
      exactWeekly,
      exactCredits,
      exactSubQuotas,
      daily7d: [...dailyMap.values()],
      topModel: null,
      note: agyLive
        ? 'Exact 5h & weekly sub-quotas auto-synced via official `agy usage --json` CLI.'
        : snapshot
          ? 'Loaded dual sub-quotas from local Antigravity quota snapshot.'
          : 'Install/sign into the official Antigravity CLI (`agy`) for automatic live quota sync.',
    };
  }
}
