export type ProviderId = 'anthropic' | 'openai' | 'antigravity';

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
  weeklyUsedPercent: number | null;
  weeklyResetsAt: string | null;
  speed: number | null;
  weeklySpeed: number | null;
}

export type ExactSubQuota = Omit<SubQuotaState, 'label' | 'speed' | 'weeklySpeed'>;

export interface QuotaWindowState {
  usedPercent: number | null;
  resetsAt: string | null;
  windowMinutes: number;
}

export interface QuotaWindowView extends QuotaWindowState {
  /** 1 uses exactly 100% in one window; null while not known */
  speed: number | null;
}

export interface CreditsState {
  balanceUsd: number | null;
  usingCredits: boolean;
}

export interface ClaudeHookStatus {
  installed: boolean;
  lastUpdatedAt: string | null;
}

export interface LocalAdapterScanResult {
  providerId: ProviderId;
  detected: boolean;
  filesScanned: number;
  sessionCountLifetime: number;
  planType: string | null;
  tokensLifetime: TokenBreakdown;
  /** 10 buckets of 30 minutes each for the rolling 5-hour window */
  sparkline5h: number[];
  /** Tokens per hour estimated from recent active buckets */
  burnRateTokensPerHour: number;
  /** The exact* values are as last recorded by the official local source; they may be past their reset */
  exactFiveHour: QuotaWindowState | null;
  exactWeekly: QuotaWindowState | null;
  exactCredits: { balanceUsd: number | null; hasCredits: boolean } | null;
  exactSubQuotas: ExactSubQuota[] | null;
  /** When the exact* values were recorded; 0 if never */
  exactUpdatedMs: number;
  dailyHistory: DailyActivity[];
  hookStatus: ClaudeHookStatus | null;
  note: string;
}

export interface ProviderAdapterContext {
  customPath: string | null;
  nowMs: number;
}

export interface ProviderAdapter {
  readonly id: ProviderId;
  getDefaultPaths(): string[];
  scan(ctx: ProviderAdapterContext): LocalAdapterScanResult;
}

export interface ProviderManualState {
  fiveHourUsedPercent?: number | null;
  fiveHourResetsAt?: string | null;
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
    }
  >;
  updatedAt?: string | null;
}

export interface ActivePromoView {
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
}

export interface ProviderView {
  id: ProviderId;
  name: string;
  poolTag: 'Shared Pool' | 'Independent Pool';
  syncMode: SyncMode;
  syncLabel: 'Auto-Synced' | 'Local + Manual' | 'Manual';
  planLabel: string | null;
  sessionCountLifetime: number;
  fiveHour: QuotaWindowView;
  weekly: QuotaWindowView;
  credits: CreditsState;
  subQuotas: SubQuotaState[] | null;
  tokensLifetime: TokenBreakdown;
  sparkline5h: number[];
  burnRateTokensPerHour: number;
  status: HealthStatus;
  dailyHistory: DailyActivity[];
  activePromo: ActivePromoView | null;
  hookStatus: ClaudeHookStatus | null;
  /** When the limits shown were read from their source; null if they never were */
  limitsUpdatedAt: string | null;
  note: string;
}

export interface DashboardResponse {
  mode: 'live' | 'demo';
  refreshing: boolean;
  providers: ProviderView[];
  settings: AppSettings;
}

export interface LocalPathInfo {
  providerId: ProviderId;
  name: string;
  defaultPaths: string[];
  detected: boolean;
  filesScanned: number;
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
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  error?: string;
}
