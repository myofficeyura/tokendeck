import type {
  DashboardResponse,
  HealthStatus,
  LocalAdapterScanResult,
  LocalPathInfo,
  PersistedState,
  ProviderId,
  ProviderView,
  SyncMode,
} from '../../shared/types.js';
import { nextWeeklyReset } from '../../shared/pacing.js';
import { getActivePromo } from '../../shared/promos.js';
import { PROVIDER_ADAPTERS } from '../adapters/index.js';
import { isAnyCliRefreshing, onCliSettled, refreshAllClis } from '../adapters/cliPoller.js';
import { buildDemoDashboard } from '../demo.js';
import { loadState } from '../store.js';
import { addSpeeds } from './speed.js';

const PROVIDER_META: Record<ProviderId, { name: string; poolTag: ProviderView['poolTag'] }> = {
  anthropic: { name: 'Claude Code', poolTag: 'Shared Pool' },
  openai: { name: 'Codex', poolTag: 'Shared Pool' },
  antigravity: { name: 'Antigravity', poolTag: 'Independent Pool' },
};

const SUB_QUOTAS = [
  { id: 'gemini', label: 'Gemini Models' },
  { id: 'claude_gpt', label: 'Claude / GPT Models' },
];

const SYNC_LABELS: Record<SyncMode, ProviderView['syncLabel']> = {
  auto_synced: 'Auto-Synced',
  local_manual: 'Local + Manual',
  manual: 'Manual',
};

interface WindowReading {
  usedPercent?: number | null;
  resetsAt?: string | null;
}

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

/** What a reading still says now: past its reset time, only `afterReset` is known of the usage. */
function currentWindow({ usedPercent, resetsAt }: WindowReading, nowMs: number, afterReset: 0 | null) {
  const resetMs = Date.parse(resetsAt ?? '');
  const used = typeof usedPercent === 'number' ? Math.min(100, Math.max(0, Math.round(usedPercent))) : null;
  return {
    usedPercent: used !== null && resetMs <= nowMs ? afterReset : used,
    resetsAt: resetMs > nowMs ? new Date(resetMs).toISOString() : null,
  };
}

function busiest<T extends { usedPercent: number | null }>(windows: T[]): T {
  return windows.reduce((a, b) => ((b.usedPercent ?? -1) > (a.usedPercent ?? -1) ? b : a));
}

export function mergeProvider(
  scan: LocalAdapterScanResult,
  state: PersistedState,
  nowMs: number,
): ProviderView {
  const { name, poolTag } = PROVIDER_META[scan.providerId];
  const manual = state.manual[scan.providerId] ?? {};
  const activePromo = getActivePromo(scan.providerId, nowMs);

  const manualUpdatedMs = Date.parse(manual.updatedAt ?? '') || 0;
  const manualIsNewer = manualUpdatedMs > scan.exactUpdatedMs;
  const limitsUpdatedMs = Math.max(manualUpdatedMs, scan.exactUpdatedMs);

  // Codex logs every turn here, so no newer reading means no use since the reset. The other two are also
  // used where this machine sees nothing, so until they are read again their usage is unknown, not 0%.
  const afterReset = scan.providerId === 'openai' ? 0 : null;

  const pickWindow = (manualReading: WindowReading, exactReading: WindowReading) => {
    const exact = currentWindow(exactReading, nowMs, afterReset);
    if (typeof manualReading.usedPercent !== 'number') return exact;
    const manualExpired = Date.parse(manualReading.resetsAt ?? '') <= nowMs;
    if (exact.usedPercent !== null && (!manualIsNewer || manualExpired)) return exact;
    return currentWindow({ ...manualReading, resetsAt: manualReading.resetsAt ?? exact.resetsAt }, nowMs, afterReset);
  };

  let fiveHour = pickWindow(
    { usedPercent: manual.fiveHourUsedPercent, resetsAt: manual.fiveHourResetsAt },
    scan.exactFiveHour ?? {},
  );
  let weekly = pickWindow(
    { usedPercent: manual.weeklyUsedPercent, resetsAt: manual.weeklyResetsAt },
    scan.exactWeekly ?? {},
  );
  // Claude Code can leave the weekly window out, so the reading in use may have no reset of its own
  if (scan.providerId === 'anthropic' && weekly.usedPercent !== null) {
    weekly.resetsAt ??= nextWeeklyReset(scan.exactWeekly?.resetsAt ?? manual.weeklyResetsAt, nowMs);
  }

  const pools =
    scan.providerId === 'antigravity'
      ? SUB_QUOTAS.map(({ id, label }) => {
          const exact = scan.exactSubQuotas?.find((s) => s.id === id);
          const sub = manual.subQuotas?.[id];
          return {
            id,
            label,
            fiveHour: pickWindow(sub ?? {}, exact ?? {}),
            weekly: pickWindow(
              { usedPercent: sub?.weeklyUsedPercent, resetsAt: sub?.weeklyResetsAt },
              { usedPercent: exact?.weeklyUsedPercent, resetsAt: exact?.weeklyResetsAt },
            ),
          };
        })
      : null;
  if (pools) {
    fiveHour = busiest([fiveHour, ...pools.map((p) => p.fiveHour)]);
    weekly = busiest([weekly, ...pools.map((p) => p.weekly)]);
  }

  const hasExact =
    scan.exactFiveHour !== null || Boolean(scan.exactSubQuotas?.some((s) => s.usedPercent !== null));
  const balanceUsd = manual.creditsBalanceUsd ?? scan.exactCredits?.balanceUsd ?? null;
  const hasCredits = (balanceUsd !== null && balanceUsd > 0) || Boolean(scan.exactCredits?.hasCredits);
  const usingCredits =
    (manual.usingCreditsOverride === true &&
      (!hasExact || manualIsNewer) &&
      fiveHour.usedPercent !== 0 &&
      !(Date.parse(manual.fiveHourResetsAt ?? '') <= nowMs)) ||
    (!pools && fiveHour.usedPercent === 100 && hasCredits);

  const syncMode: SyncMode =
    hasExact || scan.hookStatus?.installed ? 'auto_synced' : scan.detected ? 'local_manual' : 'manual';
  const planLabel = manual.planLabel ?? scan.planType;

  return {
    id: scan.providerId,
    name,
    poolTag,
    syncMode,
    syncLabel: SYNC_LABELS[syncMode],
    planLabel: planLabel ? planLabel.charAt(0).toUpperCase() + planLabel.slice(1) : null,
    sessionCountLifetime: scan.sessionCountLifetime,
    // Speeds need earlier readings too: addSpeeds fills them in
    fiveHour: { ...fiveHour, windowMinutes: scan.exactFiveHour?.windowMinutes ?? 300, speed: null },
    weekly: { ...weekly, windowMinutes: scan.exactWeekly?.windowMinutes ?? 10080, speed: null },
    credits: { balanceUsd, usingCredits },
    subQuotas:
      pools?.map((pool) => ({
        id: pool.id,
        label: pool.label,
        ...pool.fiveHour,
        weeklyUsedPercent: pool.weekly.usedPercent,
        weeklyResetsAt: pool.weekly.resetsAt,
        speed: null,
        weeklySpeed: null,
      })) ?? null,
    tokensLifetime: scan.tokensLifetime,
    sparkline5h: scan.sparkline5h,
    burnRateTokensPerHour: scan.burnRateTokensPerHour,
    status: computeHealth(fiveHour.usedPercent, usingCredits, state.settings.warningThresholdPercent),
    dailyHistory: scan.dailyHistory,
    activePromo,
    hookStatus: scan.hookStatus,
    limitsUpdatedAt: limitsUpdatedMs ? new Date(limitsUpdatedMs).toISOString() : null,
    note: activePromo
      ? `${activePromo.label} active (${activePromo.multiplier}x limit · auto-reverts after ${new Date(activePromo.endsAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}). ${scan.note}`
      : scan.note,
  };
}

const CACHE_TTL_MS = 10_000;
let cachedScans: { ts: number; results: LocalAdapterScanResult[] } | null = null;
let dashboardChangeListener: (() => void) | null = null;

onCliSettled(() => {
  cachedScans = null;
  dashboardChangeListener?.();
});

export function setDashboardChangeListener(listener: () => void): void {
  dashboardChangeListener = listener;
}

function scanAllAdapters(state: PersistedState): LocalAdapterScanResult[] {
  const nowMs = Date.now();
  if (!cachedScans || nowMs - cachedScans.ts >= CACHE_TTL_MS) {
    const { customPaths } = state.settings;
    cachedScans = {
      ts: nowMs,
      results: PROVIDER_ADAPTERS.map((a) => a.scan({ customPath: customPaths[a.id] ?? null, nowMs })),
    };
  }
  return cachedScans.results;
}

export function getDashboard(options: { demo?: boolean; forceScan?: boolean } = {}): DashboardResponse {
  const state = loadState();
  // Before the demo check, so a folder changed in demo mode is read on the switch back to live
  if (options.forceScan) cachedScans = null;
  if (options.demo) return buildDemoDashboard(state.settings);

  const nowMs = Date.now();
  const providers = addSpeeds(scanAllAdapters(state).map((scan) => mergeProvider(scan, state, nowMs)), nowMs);
  return { mode: 'live', refreshing: isAnyCliRefreshing(), providers, settings: state.settings };
}

/** Re-reads the local logs now and asks the CLIs for fresh limits in the background. */
export function rescan(): DashboardResponse {
  refreshAllClis();
  return getDashboard({ forceScan: true });
}

export function getLocalPathsInfo(): LocalPathInfo[] {
  return scanAllAdapters(loadState()).map((scan, i) => ({
    providerId: scan.providerId,
    name: PROVIDER_META[scan.providerId].name,
    defaultPaths: PROVIDER_ADAPTERS[i].getDefaultPaths(),
    detected: scan.detected,
    filesScanned: scan.filesScanned,
  }));
}
