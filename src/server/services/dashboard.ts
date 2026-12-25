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
import { DEFAULT_FIVE_HOUR_QUOTA_USD } from '../../shared/pricing.js';
import { computeRoutingRecommendations } from '../../shared/routing.js';
import { getActivePromo } from '../../shared/promos.js';
import { PROVIDER_ADAPTERS } from '../adapters/index.js';
import { buildDemoDashboard } from '../demo.js';
import { loadState, STATE_FILE } from '../store.js';

const PROVIDER_META: Record<
  ProviderId,
  { name: string; subtitle: string; poolType: 'shared' | 'independent' }
> = {
  anthropic: {
    name: 'Claude',
    subtitle: 'Claude + Claude Code',
    poolType: 'shared',
  },
  openai: {
    name: 'OpenAI',
    subtitle: 'ChatGPT + Codex',
    poolType: 'shared',
  },
  antigravity: {
    name: 'Antigravity',
    subtitle: 'Independent of Gemini App',
    poolType: 'independent',
  },
  gemini: {
    name: 'Gemini',
    subtitle: 'Standalone Gemini App',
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

  // Estimate remaining tokens at current percentage ratio
  const tokensPerPercent = tokens5hTotal / Math.max(1, usedPercent);
  const remainingTokens = (100 - usedPercent) * tokensPerPercent;
  const hoursRemaining = remainingTokens / burnRateTokensPerHour;
  if (!Number.isFinite(hoursRemaining) || hoursRemaining <= 0) return null;
  if (hoursRemaining > 12) return 'Light burn pace · ample runway';

  const minutes = hoursRemaining * 60;
  return `At current pace: ${formatDurationMinutes(minutes)} remaining before credit overflow`;
}

function normalizeResetIso(resetsAt: string | null | undefined, nowMs: number): {
  resetsAt: string | null;
  expired: boolean;
} {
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

  // Determine plan multiplier for Claude auto-estimation (e.g., Max 5x / Max 20x)
  const monthlySubUsd =
    typeof manual.monthlySubUsd === 'number'
      ? manual.monthlySubUsd
      : state.settings.monthlySubUsd[scan.providerId] ?? 20;
  const planStr = (manual.planLabel ?? scan.planType ?? '').toLowerCase();
  const estScale =
    scan.providerId === 'anthropic'
      ? planStr.includes('20x') || monthlySubUsd >= 180
        ? 20
        : planStr.includes('5x') || planStr.includes('max') || monthlySubUsd >= 90
          ? 5
          : 1
      : 1;

  // Active date-aware usage promotion (e.g. Claude Holiday 2x Promo through Jan 3, 2027 PT)
  const activePromo = getActivePromo(scan.providerId, state.settings.promos, nowMs);
  const promoMultiplier = activePromo?.multiplier ?? 1;

  // Determine whether manual sync overrides local data (newer timestamp or missing exact quota)
  const manualUpdatedMs = manual.updatedAt ? Date.parse(manual.updatedAt) : -1;
  const hasManualFiveHour = typeof manual.fiveHourUsedPercent === 'number';
  const hasManualWeekly = typeof manual.weeklyUsedPercent === 'number';

  // Compute auto-estimated % directly from raw API spend against (base budget * planScale * promoMultiplier)
  // BEFORE clamping to 100%, so a 2x promo fills the bar at exact half speed and reverts to 1x after expiry.
  const baseFiveHourBudget =
    scan.estimatedFiveHour?.estimatedQuotaUsd ?? DEFAULT_FIVE_HOUR_QUOTA_USD[scan.providerId];
  const baseWeeklyBudget = scan.estimatedWeekly?.estimatedQuotaUsd ?? baseFiveHourBudget * 10;

  const scaledEstFiveHourPct = scan.estimatedFiveHour
    ? scan.tokens5h.total === 0
      ? 0
      : Math.min(
          100,
          Math.max(
            1,
            Math.round((scan.apiValue5hUsd / (baseFiveHourBudget * estScale * promoMultiplier)) * 100),
          ),
        )
    : null;

  const scaledEstWeeklyPct = scan.estimatedWeekly
    ? scan.tokens7d.total === 0
      ? 0
      : Math.min(
          100,
          Math.max(
            1,
            Math.round((scan.apiValue7dUsd / (baseWeeklyBudget * estScale * promoMultiplier)) * 100),
          ),
        )
    : null;

  const useManualFiveHour =
    hasManualFiveHour &&
    (!scan.exactFiveHour || scan.providerId !== 'openai' || manualUpdatedMs > nowMs - 2 * 60 * 60_000);

  const rawFiveHourPct = useManualFiveHour
    ? manual.fiveHourUsedPercent!
    : scan.exactFiveHour?.usedPercent ??
      scaledEstFiveHourPct ??
      (scan.providerId === 'gemini' ? 0 : null);

  const rawFiveHourReset =
    manual.fiveHourResetsAt ??
    scan.exactFiveHour?.resetsAt ??
    scan.estimatedFiveHour?.resetsAt ??
    scan.estimatedWindowResetsAt;
  const norm5h = normalizeResetIso(rawFiveHourReset, nowMs);
  const effectiveFiveHourPct =
    norm5h.expired && rawFiveHourPct !== null && !scan.exactFiveHour ? 0 : rawFiveHourPct;

  const rawWeeklyPct = hasManualWeekly
    ? manual.weeklyUsedPercent!
    : scan.exactWeekly?.usedPercent ??
      scaledEstWeeklyPct ??
      (scan.providerId === 'gemini' ? 0 : null);
  const normWeekly = normalizeResetIso(manual.weeklyResetsAt ?? scan.exactWeekly?.resetsAt, nowMs);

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

  // Sub-quotas (Antigravity: Gemini Models + Claude / GPT Models)
  let subQuotas: SubQuotaState[] | null = null;
  let usedEstimatedSub = false;
  if (scan.providerId === 'antigravity') {
    const baseSubs =
      scan.exactSubQuotas?.some((s) => s.usedPercent !== null)
        ? scan.exactSubQuotas
        : scan.estimatedSubQuotas ??
          scan.exactSubQuotas ?? [
            { id: 'gemini', label: 'Gemini Models', usedPercent: 0, resetsAt: null },
            { id: 'claude_gpt', label: 'Claude / GPT Models', usedPercent: 0, resetsAt: null },
          ];
    usedEstimatedSub =
      !scan.exactSubQuotas?.some((s) => s.usedPercent !== null) && scan.estimatedSubQuotas !== null;

    subQuotas = baseSubs.map((sub) => {
      const m = manual.subQuotas?.[sub.id];
      const rawPct = typeof m?.usedPercent === 'number' ? m.usedPercent : sub.usedPercent ?? 0;
      const norm = normalizeResetIso(m?.resetsAt ?? sub.resetsAt, nowMs);
      const pct = norm.expired && rawPct !== null ? 0 : rawPct;
      const status = computeHealth(pct, usingCredits, threshold);
      return {
        id: sub.id,
        label: sub.label,
        usedPercent: pct,
        resetsAt: norm.resetsAt,
        estimatedQuotaUsd:
          typeof m?.estimatedQuotaUsd === 'number'
            ? m.estimatedQuotaUsd
            : DEFAULT_FIVE_HOUR_QUOTA_USD.antigravity / 2,
        status,
        paceLabel:
          pct === null
            ? 'Ready'
            : pct >= 100
              ? 'Exhausted · waiting for reset'
              : pct === 0
                ? 'Ready'
                : `${Math.round(100 - pct)}% remaining`,
      };
    });
  }

  // If sub-quotas exist and no explicit outer 5h % was set, reflect the highest active sub-quota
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

  const hasExactQuota =
    Boolean(scan.exactFiveHour) ||
    Boolean(scan.exactSubQuotas?.some((s) => s.usedPercent !== null));
  const usedEstimation =
    !useManualFiveHour &&
    (scaledEstFiveHourPct !== null || usedEstimatedSub) &&
    !hasExactQuota;

  let syncMode: SyncMode;
  let syncLabel: ProviderView['syncLabel'];
  if (hasExactQuota && scan.detected) {
    syncMode = 'auto_synced';
    syncLabel = 'Auto-Synced';
  } else if (usedEstimation) {
    syncMode = 'auto_estimated';
    syncLabel = 'Auto-Estimated';
  } else if (scan.detected) {
    syncMode = 'local_manual';
    syncLabel = 'Local + Manual';
  } else if (scan.providerId === 'gemini' && !hasManualFiveHour) {
    syncMode = 'manual';
    syncLabel = 'Ready · Web';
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
    lastActivityAt: scan.lastActivityAt,
    fiveHour: {
      usedPercent: finalFiveHourPct === null ? null : Math.round(finalFiveHourPct),
      resetsAt: finalFiveHourReset,
      estimatedQuotaUsd:
        typeof manual.fiveHourQuotaUsd === 'number'
          ? manual.fiveHourQuotaUsd
          : Number((DEFAULT_FIVE_HOUR_QUOTA_USD[scan.providerId] * promoMultiplier).toFixed(2)),
      windowMinutes: scan.exactFiveHour?.windowMinutes ?? 300,
    },
    weekly: {
      usedPercent: rawWeeklyPct === null ? null : Math.round(rawWeeklyPct),
      resetsAt: normWeekly.resetsAt,
      estimatedQuotaUsd: monthlySubUsd,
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
    displayModeOverride: manual.displayModeOverride ?? null,
    manualUpdatedAt: manual.updatedAt ?? null,
    activePromo,
    note: activePromo
      ? `${activePromo.label} active (${activePromo.multiplier}x limit · auto-reverts to 1x after ${new Date(activePromo.endsAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}).${scan.note ? ` ${scan.note}` : ''}`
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
