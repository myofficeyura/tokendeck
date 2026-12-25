import type {
  DashboardResponse,
  DashboardSummary,
  HealthStatus,
  LocalAdapterScanResult,
  LocalPathInfo,
  PersistedState,
  ProviderId,
  ProviderView,
  SubQuotaState,
  SyncMode,
} from '../../shared/types.js';
import { computeRoutingRecommendations } from '../../shared/routing.js';
import { getActivePromo } from '../../shared/promos.js';
import { getClaudeHookStatus, readClaudeLiveQuota } from '../claudeHook.js';
import { PROVIDER_ADAPTERS } from '../adapters/index.js';
import { isAgyRefreshing, onAgyUpdated, triggerAgyRefresh } from '../adapters/antigravity.js';
import { buildDemoDashboard } from '../demo.js';
import { loadState, STATE_FILE } from '../store.js';

const PROVIDER_META: Record<
  ProviderId,
  { name: string; subtitle: string; poolType: 'shared' | 'independent' }
> = {
  anthropic: {
    name: 'Claude Code',
    subtitle: 'Claude + Claude Code',
    poolType: 'shared',
  },
  openai: {
    name: 'Codex',
    subtitle: 'ChatGPT + Codex',
    poolType: 'shared',
  },
  antigravity: {
    name: 'Antigravity',
    subtitle: 'Gemini & Claude/GPT pools',
    poolType: 'independent',
  },
};

function computeHealth(
  usedPercent: number | null,
  usingCredits: boolean,
  warningThreshold: number,
): HealthStatus {
  if (usingCredits) return 'credits';
  if (usedPercent === null) return 'unknown';
  if (usedPercent >= 100) return 'depleted';
  if (usedPercent >= warningThreshold) return 'warning';
  return 'healthy';
}

function formatDurationMinutes(minutes: number): string {
  if (minutes < 1) return '<1m';
  if (minutes < 60) return `~${Math.round(minutes)}m`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m > 0 ? `~${h}h ${m}m` : `~${h}h`;
}

function estimatePaceLabel(
  usedPercent: number | null,
  usingCredits: boolean,
  burnRateTokensPerHour: number,
  tokens5hTotal: number,
): string | null {
  if (usingCredits) return 'Overflow active · burning paid credits';
  if (usedPercent === null) return null;
  if (usedPercent >= 100) return 'Pool depleted · waiting for 5h reset';
  if (usedPercent <= 2) return 'Fresh window · full capacity available';
  if (burnRateTokensPerHour <= 0 || tokens5hTotal <= 0) {
    return `${Math.round(100 - usedPercent)}% remaining in rolling window`;
  }

  const tokensPerPercent = tokens5hTotal / Math.max(1, usedPercent);
  const remainingTokens = (100 - usedPercent) * tokensPerPercent;
  const hoursRemaining = remainingTokens / burnRateTokensPerHour;
  if (!Number.isFinite(hoursRemaining) || hoursRemaining <= 0) return null;
  if (hoursRemaining > 12) return 'Light burn pace · ample runway';

  return `At current pace: ${formatDurationMinutes(hoursRemaining * 60)} before credit overflow`;
}

function normalizeResetIso(
  resetsAt: string | null | undefined,
  nowMs: number,
): { resetsAt: string | null; expired: boolean } {
  if (!resetsAt) return { resetsAt: null, expired: false };
  const ms = Date.parse(resetsAt);
  if (!Number.isFinite(ms)) return { resetsAt: null, expired: false };
  if (ms <= nowMs) return { resetsAt: null, expired: true };
  return { resetsAt: new Date(ms).toISOString(), expired: false };
}

export function mergeProvider(
  scan: LocalAdapterScanResult,
  state: PersistedState,
  nowMs: number,
): ProviderView {
  const meta = PROVIDER_META[scan.providerId];
  const manual = state.manual[scan.providerId] ?? {};
  const threshold = state.settings.warningThresholdPercent;

  const monthlySubUsd =
    typeof manual.monthlySubUsd === 'number'
      ? manual.monthlySubUsd
      : state.settings.monthlySubUsd[scan.providerId] ?? 20;

  const activePromo = getActivePromo(scan.providerId, state.settings.promos, nowMs);

  const manualUpdatedMs = manual.updatedAt ? Date.parse(manual.updatedAt) : -1;
  const hasManualFiveHour = typeof manual.fiveHourUsedPercent === 'number';
  const hasManualWeekly = typeof manual.weeklyUsedPercent === 'number';

  const hookStatus = scan.providerId === 'anthropic' ? getClaudeHookStatus() : null;
  const liveClaude = scan.providerId === 'anthropic' ? readClaudeLiveQuota() : null;

  // Timestamp-based priority so live official sources ALWAYS overwrite an older manual paste:
  // - Claude Code: whenever claude_live.json was updated after manual.updatedAt, live wins immediately.
  // - Codex: whenever the latest rollout log activity is newer than manual.updatedAt, live wins.
  // - Antigravity: official `agy usage --json` always wins unless user manually calibrated in the last 5 min.
  const liveSourceUpdatedMs =
    scan.providerId === 'anthropic'
      ? liveClaude?.updatedAt
        ? Date.parse(liveClaude.updatedAt)
        : -1
      : scan.providerId === 'openai'
        ? scan.lastActivityAt
          ? Date.parse(scan.lastActivityAt)
          : -1
        : nowMs;

  const hasExactFiveHour = scan.exactFiveHour !== null;
  const useManualFiveHour =
    hasManualFiveHour &&
    (!hasExactFiveHour ||
      (scan.providerId === 'antigravity'
        ? manualUpdatedMs > nowMs - 5 * 60_000
        : manualUpdatedMs > liveSourceUpdatedMs));

  const rawFiveHourPct = useManualFiveHour
    ? manual.fiveHourUsedPercent!
    : scan.exactFiveHour?.usedPercent ?? null;

  const rawFiveHourReset = useManualFiveHour
    ? manual.fiveHourResetsAt ?? scan.exactFiveHour?.resetsAt
    : scan.exactFiveHour?.resetsAt ?? scan.estimatedWindowResetsAt;
  const norm5h = normalizeResetIso(rawFiveHourReset, nowMs);
  const effectiveFiveHourPct =
    norm5h.expired && rawFiveHourPct !== null && !hasExactFiveHour ? 0 : rawFiveHourPct;

  const useManualWeekly =
    hasManualWeekly &&
    (!scan.exactWeekly ||
      (scan.providerId === 'antigravity'
        ? manualUpdatedMs > nowMs - 5 * 60_000
        : manualUpdatedMs > liveSourceUpdatedMs));

  const rawWeeklyPct = useManualWeekly
    ? manual.weeklyUsedPercent!
    : scan.exactWeekly?.usedPercent ?? null;
  const normWeekly = normalizeResetIso(
    useManualWeekly ? (manual.weeklyResetsAt ?? scan.exactWeekly?.resetsAt) : scan.exactWeekly?.resetsAt,
    nowMs,
  );

  const creditsBalanceUsd =
    typeof manual.creditsBalanceUsd === 'number'
      ? manual.creditsBalanceUsd
      : scan.exactCredits?.balanceUsd ?? null;
  const hasCredits =
    (creditsBalanceUsd !== null && creditsBalanceUsd > 0) || Boolean(scan.exactCredits?.hasCredits);
  const usingCredits =
    typeof manual.usingCreditsOverride === 'boolean'
      ? manual.usingCreditsOverride
      : Boolean(effectiveFiveHourPct !== null && effectiveFiveHourPct >= 100 && hasCredits);

  // Sub-quotas (Antigravity: Gemini Models & Claude / GPT Models, with BOTH 5h & weekly limits)
  let subQuotas: SubQuotaState[] | null = null;
  let hasExactSubQuotas = false;
  if (scan.providerId === 'antigravity') {
    const baseSubs = scan.exactSubQuotas ?? [
      { id: 'gemini', label: 'Gemini Models', usedPercent: null, resetsAt: null, weeklyUsedPercent: null, weeklyResetsAt: null },
      { id: 'claude_gpt', label: 'Claude / GPT Models', usedPercent: null, resetsAt: null, weeklyUsedPercent: null, weeklyResetsAt: null },
    ];
    hasExactSubQuotas = Boolean(scan.exactSubQuotas?.some((s) => s.usedPercent !== null));

    subQuotas = baseSubs.map((sub) => {
      const m = manual.subQuotas?.[sub.id];
      const useMan =
        typeof m?.usedPercent === 'number' &&
        (!hasExactSubQuotas || manualUpdatedMs > nowMs - 5 * 60_000);
      const rawPct = useMan ? m!.usedPercent! : sub.usedPercent;
      const norm = normalizeResetIso(useMan ? (m?.resetsAt ?? sub.resetsAt) : sub.resetsAt, nowMs);
      const pct = norm.expired && rawPct !== null && !hasExactSubQuotas ? 0 : rawPct;

      const rawWkPct =
        typeof m?.weeklyUsedPercent === 'number' && (!hasExactSubQuotas || manualUpdatedMs > nowMs - 5 * 60_000)
          ? m.weeklyUsedPercent
          : sub.weeklyUsedPercent ?? null;
      const normWk = normalizeResetIso(sub.weeklyResetsAt ?? m?.weeklyResetsAt, nowMs);

      const status = computeHealth(pct, usingCredits, threshold);
      return {
        id: sub.id,
        label: sub.label,
        usedPercent: pct,
        resetsAt: norm.resetsAt,
        weeklyUsedPercent: rawWkPct,
        weeklyResetsAt: normWk.resetsAt,
        estimatedQuotaUsd: null,
        status,
        paceLabel:
          pct === null
            ? null
            : pct >= 100
              ? 'Exhausted'
              : `${Math.round(100 - pct)}% left`,
      };
    });
  }

  let finalFiveHourPct = effectiveFiveHourPct;
  let finalFiveHourReset = norm5h.resetsAt;
  if (subQuotas && finalFiveHourPct === null) {
    const synced = subQuotas.filter((s) => s.usedPercent !== null);
    if (synced.length > 0) {
      const busiest = [...synced].sort((a, b) => (b.usedPercent ?? 0) - (a.usedPercent ?? 0))[0];
      finalFiveHourPct = busiest.usedPercent;
      finalFiveHourReset = busiest.resetsAt;
    }
  }

  const status = computeHealth(finalFiveHourPct, usingCredits, threshold);

  let syncMode: SyncMode;
  let syncLabel: ProviderView['syncLabel'];
  if ((hasExactFiveHour || hasExactSubQuotas || (scan.providerId === 'anthropic' && hookStatus?.installed)) && scan.detected) {
    syncMode = 'auto_synced';
    syncLabel = 'Auto-Synced';
  } else if (scan.providerId === 'anthropic' && hookStatus?.installed) {
    syncMode = 'auto_synced';
    syncLabel = 'Auto-Synced';
  } else if (scan.detected) {
    syncMode = 'local_manual';
    syncLabel = 'Local + Manual';
  } else {
    syncMode = 'manual';
    syncLabel = 'Manual';
  }

  const estimatedMonthlyApiUsd = scan.apiValue7dUsd * 4.28;
  const estimatedSavingsMonthlyUsd = Number(
    Math.max(0, estimatedMonthlyApiUsd - monthlySubUsd).toFixed(2),
  );
  const planLabel = manual.planLabel ?? scan.planType ?? null;

  return {
    id: scan.providerId,
    name: meta.name,
    subtitle: meta.subtitle,
    poolType: meta.poolType,
    poolTag: meta.poolType === 'shared' ? 'Shared Pool' : 'Independent Pool',
    syncMode,
    syncLabel,
    planLabel: planLabel ? planLabel.charAt(0).toUpperCase() + planLabel.slice(1) : null,
    detected: scan.detected,
    pathsChecked: scan.pathsChecked,
    matchedPath: scan.matchedPath,
    filesScanned: scan.filesScanned,
    sessionCount7d: scan.sessionCount7d,
    sessionCountLifetime: scan.sessionCountLifetime,
    lastActivityAt: scan.lastActivityAt,
    fiveHour: {
      usedPercent: finalFiveHourPct === null ? null : Math.round(finalFiveHourPct),
      resetsAt: finalFiveHourReset,
      estimatedQuotaUsd:
        typeof manual.fiveHourQuotaUsd === 'number'
          ? manual.fiveHourQuotaUsd
          : null,
      windowMinutes: scan.exactFiveHour?.windowMinutes ?? 300,
    },
    weekly: {
      usedPercent: rawWeeklyPct === null ? null : Math.round(rawWeeklyPct),
      resetsAt: normWeekly.resetsAt,
      estimatedQuotaUsd: null,
      windowMinutes: scan.exactWeekly?.windowMinutes ?? 10080,
    },
    credits: {
      balanceUsd: creditsBalanceUsd,
      hasCredits,
      usingCredits,
    },
    subQuotas,
    tokens5h: scan.tokens5h,
    tokens7d: scan.tokens7d,
    tokensLifetime: scan.tokensLifetime,
    apiValue7dUsd: scan.apiValue7dUsd,
    monthlySubUsd,
    estimatedSavingsMonthlyUsd,
    sparkline5h: scan.sparkline5h,
    burnRateTokensPerHour: scan.burnRateTokensPerHour,
    paceLabel: estimatePaceLabel(
      finalFiveHourPct,
      usingCredits,
      scan.burnRateTokensPerHour,
      scan.tokens5h.total,
    ),
    status,
    topModel: scan.topModel,
    daily7d: scan.daily7d,
    dailyHistory: scan.dailyHistory,
    displayModeOverride: manual.displayModeOverride ?? null,
    manualUpdatedAt: manual.updatedAt ?? null,
    activePromo,
    hookStatus,
    note: activePromo
      ? `${activePromo.label} active (${activePromo.multiplier}x limit · auto-reverts after ${new Date(activePromo.endsAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}).${scan.note ? ` ${scan.note}` : ''}`
      : scan.note,
  };
}

function summarize(providers: ProviderView[]): DashboardSummary {
  const withPct = providers.filter((p) => p.fiveHour.usedPercent !== null);
  const byTokens = [...providers].sort((a, b) => b.tokens7d.total - a.tokens7d.total);

  const mostUsedProvider =
    withPct.length > 0
      ? [...withPct].sort((a, b) => (b.fiveHour.usedPercent ?? 0) - (a.fiveHour.usedPercent ?? 0))[0]
      : byTokens[0] && byTokens[0].tokens7d.total > 0
        ? byTokens[0]
        : null;

  const readyProvider =
    withPct.length > 0
      ? [...withPct]
          .filter((p) => !p.credits.usingCredits)
          .sort((a, b) => (a.fiveHour.usedPercent ?? 100) - (b.fiveHour.usedPercent ?? 100))[0] ??
        null
      : null;

  const totalApiValue7dUsd = Number(
    providers.reduce((sum, p) => sum + p.apiValue7dUsd, 0).toFixed(2),
  );
  const totalEstimatedMonthlyApiUsd = Number((totalApiValue7dUsd * 4.28).toFixed(2));
  const totalMonthlySubUsd = Number(
    providers.reduce((sum, p) => sum + p.monthlySubUsd, 0).toFixed(2),
  );
  const totalNetSavingsMonthlyUsd = Number(
    Math.max(0, totalEstimatedMonthlyApiUsd - totalMonthlySubUsd).toFixed(2),
  );

  let activeAlertsCount = 0;
  let creditsBurningCount = 0;
  for (const p of providers) {
    if (p.credits.usingCredits) {
      creditsBurningCount++;
      activeAlertsCount++;
    } else if (p.status === 'warning' || p.status === 'depleted') {
      activeAlertsCount++;
    }
  }

  const topModelProvider = [...providers]
    .filter((p) => p.topModel)
    .sort((a, b) => b.tokens7d.total - a.tokens7d.total)[0];

  return {
    mostUsed: mostUsedProvider
      ? {
          providerId: mostUsedProvider.id,
          name: mostUsedProvider.name,
          usedPercent: mostUsedProvider.fiveHour.usedPercent,
          metricLabel: mostUsedProvider.credits.usingCredits
            ? '100% · Credits'
            : mostUsedProvider.fiveHour.usedPercent !== null
              ? `${mostUsedProvider.fiveHour.usedPercent}% used`
              : `${(mostUsedProvider.tokens7d.total / 1_000_000).toFixed(1)}M tok / 7d`,
        }
      : null,
    readyUnused: readyProvider
      ? {
          providerId: readyProvider.id,
          name: readyProvider.name,
          remainingPercent:
            readyProvider.fiveHour.usedPercent === null
              ? null
              : Math.max(0, 100 - readyProvider.fiveHour.usedPercent),
          metricLabel: `${Math.max(0, 100 - (readyProvider.fiveHour.usedPercent ?? 0))}% ready`,
        }
      : null,
    totalApiValue7dUsd,
    totalEstimatedMonthlyApiUsd,
    totalMonthlySubUsd,
    totalNetSavingsMonthlyUsd,
    activeAlertsCount,
    creditsBurningCount,
    topModel: topModelProvider?.topModel ?? null,
  };
}

let cachedScans: { ts: number; results: LocalAdapterScanResult[] } | null = null;
const CACHE_TTL_MS = 10_000;
let dashboardChangeListener: (() => void) | null = null;

onAgyUpdated(() => {
  cachedScans = null;
  dashboardChangeListener?.();
});

export function setDashboardChangeListener(listener: () => void): void {
  dashboardChangeListener = listener;
}

export async function warmDashboardCache(): Promise<void> {
  triggerAgyRefresh(true);
  try {
    await scanAllAdapters(true);
  } catch {
    // Ignore pre-warm errors
  }
}

export function triggerFastRescan(): void {
  cachedScans = null;
  triggerAgyRefresh(true);
}

export async function scanAllAdapters(force = false): Promise<LocalAdapterScanResult[]> {
  const nowMs = Date.now();
  if (!force && cachedScans && nowMs - cachedScans.ts < CACHE_TTL_MS) {
    return cachedScans.results;
  }

  const state = loadState();
  const results = await Promise.all(
    PROVIDER_ADAPTERS.map((adapter) =>
      adapter.scan({
        customPath: state.settings.customPaths[adapter.id] ?? null,
        pricing: state.settings.pricing,
        nowMs,
      }),
    ),
  );
  cachedScans = { ts: nowMs, results };
  return results;
}

export function invalidateScanCache(): void {
  cachedScans = null;
}

export async function getDashboard(options: {
  demo?: boolean;
  forceScan?: boolean;
}): Promise<DashboardResponse> {
  const state = loadState();
  const nowMs = Date.now();

  if (options.demo) {
    return buildDemoDashboard(state.settings, nowMs);
  }

  const scans = await scanAllAdapters(Boolean(options.forceScan));
  const providers = scans.map((scan) => mergeProvider(scan, state, nowMs));
  const routing = computeRoutingRecommendations(state.settings.routingRules, providers);
  const summary = summarize(providers);

  return {
    mode: 'live',
    generatedAt: new Date(nowMs).toISOString(),
    refreshing: isAgyRefreshing(),
    providers,
    routing,
    summary,
    settings: state.settings,
    dataFilePath: STATE_FILE,
  };
}

export async function getLocalPathsInfo(): Promise<LocalPathInfo[]> {
  const state = loadState();
  const scans = await scanAllAdapters(false);
  return scans.map((scan) => {
    const adapter = PROVIDER_ADAPTERS.find((a) => a.id === scan.providerId)!;
    return {
      providerId: scan.providerId,
      name: PROVIDER_META[scan.providerId].name,
      defaultPaths: adapter.getDefaultPaths(),
      customPath: state.settings.customPaths[scan.providerId] ?? null,
      matchedPath: scan.matchedPath,
      detected: scan.detected,
      filesScanned: scan.filesScanned,
      syncCapability: scan.syncCapability,
      note: scan.note,
    };
  });
}
