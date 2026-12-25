export type ProviderId = 'anthropic' | 'openai' | 'antigravity';

export type PoolType = 'shared' | 'independent';

export type SyncCapability = 'auto' | 'hybrid' | 'manual';

export type SyncMode = 'auto_synced' | 'local_manual' | 'manual';

export type HealthStatus = 'healthy' | 'warning' | 'depleted' | 'credits' | 'unknown';

export interface TokenBreakdown {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  total: number;
}

export interface DailyActivity {
  /** Local date string YYYY-MM-DD */
  date: string;
  tokens: number;
  sessions: number;
}

export interface SubQuotaState {
  id: string;
  label: string;
  usedPercent: number | null;
  resetsAt: string | null;
  weeklyUsedPercent?: number | null;
  weeklyResetsAt?: string | null;
  estimatedQuotaUsd: number | null;
  status: HealthStatus;
  paceLabel: string | null;
  note?: string;
}

export interface QuotaWindowState {
  usedPercent: number | null;
  resetsAt: string | null;
  estimatedQuotaUsd: number | null;
  windowMinutes: number;
}

export interface CreditsState {
  balanceUsd: number | null;
  hasCredits: boolean;
  usingCredits: boolean;
}

export interface ClaudeHookStatus {
  installed: boolean;
  hasLiveData: boolean;
  lastUpdatedAt: string | null;
}

export interface LocalAdapterScanResult {
  providerId: ProviderId;
  detected: boolean;
  syncCapability: SyncCapability;
  pathsChecked: string[];
  matchedPath: string | null;
  filesScanned: number;
  sessionCount7d: number;
  sessionCountLifetime: number;
  lastActivityAt: string | null;
  planType: string | null;
  tokens5h: TokenBreakdown;
  tokens7d: TokenBreakdown;
  tokensLifetime: TokenBreakdown;
  /** 10 buckets of 30 minutes each for the rolling 5-hour window */
  sparkline5h: number[];
  /** Tokens per hour estimated from recent active buckets */
  burnRateTokensPerHour: number;
  /** Estimated reset ISO from oldest turn in the 5h window (metadata only) */
  estimatedWindowResetsAt: string | null;
  /** Exact 5h rate limit info from official local source */
  exactFiveHour: QuotaWindowState | null;
  /** Exact weekly rate limit info from official local source */
  exactWeekly: QuotaWindowState | null;
  /** Exact credits parsed from local source */
  exactCredits: { balanceUsd: number | null; hasCredits: boolean } | null;
  /** Exact sub-quotas read from official local source (e.g., Antigravity `agy usage --json`) */
  exactSubQuotas: Array<{
    id: string;
    label: string;
    usedPercent: number | null;
    resetsAt: string | null;
    weeklyUsedPercent?: number | null;
    weeklyResetsAt?: string | null;
  }> | null;
  daily7d: DailyActivity[];
  dailyHistory: DailyActivity[];
  topModel: string | null;
  note: string | null;
}

export interface ProviderAdapterContext {
  customPath: string | null;
  nowMs: number;
}

export interface ProviderAdapter {
  readonly id: ProviderId;
  readonly displayName: string;
  readonly poolType: PoolType;
  readonly syncCapability: SyncCapability;
  getDefaultPaths(): string[];
  scan(ctx: ProviderAdapterContext): Promise<LocalAdapterScanResult>;
}

export interface ProviderManualState {
  fiveHourUsedPercent?: number | null;
  fiveHourResetsAt?: string | null;
  fiveHourQuotaUsd?: number | null;
  weeklyUsedPercent?: number | null;
  weeklyResetsAt?: string | null;
  creditsBalanceUsd?: number | null;
  usingCreditsOverride?: boolean | null;
  planLabel?: string | null;
  subQuotas?: Record<
    string,
    {
      usedPercent?: number | null;
      resetsAt?: string | null;
      weeklyUsedPercent?: number | null;
      weeklyResetsAt?: string | null;
      estimatedQuotaUsd?: number | null;
    }
  >;
  updatedAt?: string | null;
}

export interface PromoRule {
  id: string;
  providerId: ProviderId;
  label: string;
  multiplier: number;
  startsAt: string;
  endsAt: string;
  enabled: boolean;
}

export interface ActivePromoView {
  id: string;
  label: string;
  multiplier: number;
  endsAt: string;
}

export interface AppSettings {
  privacyShield: boolean;
  alertsEnabled: boolean;
  soundEnabled: boolean;
  warningThresholdPercent: number;
  customPaths: Partial<Record<ProviderId, string>>;
  promos: PromoRule[];
}

export interface ProviderView {
  id: ProviderId;
  name: string;
  subtitle: string;
  poolType: PoolType;
  poolTag: 'Shared Pool' | 'Independent Pool';
  syncMode: SyncMode;
  syncLabel: 'Auto-Synced' | 'Local + Manual' | 'Manual';
  planLabel: string | null;
  detected: boolean;
  pathsChecked: string[];
  matchedPath: string | null;
  filesScanned: number;
  sessionCount7d: number;
  sessionCountLifetime: number;
  lastActivityAt: string | null;
  fiveHour: QuotaWindowState;
  weekly: QuotaWindowState;
  credits: CreditsState;
  subQuotas: SubQuotaState[] | null;
  tokens5h: TokenBreakdown;
  tokens7d: TokenBreakdown;
  tokensLifetime: TokenBreakdown;
  sparkline5h: number[];
  burnRateTokensPerHour: number;
  paceLabel: string | null;
  status: HealthStatus;
  topModel: string | null;
  daily7d: DailyActivity[];
  dailyHistory: DailyActivity[];
  manualUpdatedAt: string | null;
  activePromo: ActivePromoView | null;
  hookStatus?: ClaudeHookStatus | null;
  note: string | null;
}

export interface DashboardResponse {
  mode: 'live' | 'demo';
  generatedAt: string;
  refreshing?: boolean;
  providers: ProviderView[];
  settings: AppSettings;
  dataFilePath: string;
}

export interface LocalPathInfo {
  providerId: ProviderId;
  name: string;
  defaultPaths: string[];
  customPath: string | null;
  matchedPath: string | null;
  detected: boolean;
  filesScanned: number;
  syncCapability: SyncCapability;
  note: string | null;
}

export interface PersistedState {
  version: number;
  settings: AppSettings;
  manual: Partial<Record<ProviderId, ProviderManualState>>;
}

export interface AdbDevice {
  serial: string;
  state: string;
  model: string | null;
}

export interface PhoneBridgeStatus {
  port: number;
  lanEnabled: boolean;
  lanUrls: string[];
  adbAvailable: boolean;
  adbDevices: AdbDevice[];
  usbReversed: boolean;
  usbUrl: string;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  repoUrl: string;
  error?: string;
}
