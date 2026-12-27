import type {
  AppSettings,
  DailyActivity,
  DashboardResponse,
  ProviderView,
} from '../shared/types.js';
import { getActivePromo } from '../shared/promos.js';
import { toLocalDateKey } from './adapters/utils.js';

function dateDaysAgo(days: number): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - days);
  return toLocalDateKey(d.getTime());
}

function makeHistory(
  recent7: Array<{ tokens: number; sessions: number }>,
  olderDaysCount: number,
  scale: number,
): DailyActivity[] {
  const older: DailyActivity[] = [];
  for (let i = olderDaysCount; i >= 1; i--) {
    const wave = 0.55 + ((i * 7) % 10) * 0.08;
    const tokens = Math.round(2_400_000 * scale * wave);
    const sessions = Math.max(1, Math.round(3 * scale * wave));
    older.push({ date: dateDaysAgo(6 + i), tokens, sessions });
  }
  return [...older, ...recent7.map((row, i) => ({ date: dateDaysAgo(6 - i), ...row }))];
}

function sumTokens(rows: DailyActivity[]) {
  const total = rows.reduce((s, r) => s + r.tokens, 0);
  return {
    input: Math.round(total * 0.14),
    output: Math.round(total * 0.03),
    cacheRead: Math.round(total * 0.76),
    cacheWrite: Math.round(total * 0.07),
    total,
  };
}

export function buildDemoDashboard(settings: AppSettings): DashboardResponse {
  const nowMs = Date.now();
  const inMinutes = (m: number) => new Date(nowMs + m * 60_000).toISOString();
  const inDays = (d: number) => new Date(nowMs + d * 24 * 60 * 60_000).toISOString();

  const claude7 = [
    { tokens: 3_120_000, sessions: 4 },
    { tokens: 4_480_000, sessions: 5 },
    { tokens: 2_890_000, sessions: 3 },
    { tokens: 5_640_000, sessions: 6 },
    { tokens: 4_210_000, sessions: 4 },
    { tokens: 3_550_000, sessions: 3 },
    { tokens: 4_200_000, sessions: 4 },
  ];
  const claudeHist = makeHistory(claude7, 25, 1.4);

  const codex7 = [
    { tokens: 1_220_000, sessions: 2 },
    { tokens: 1_640_000, sessions: 3 },
    { tokens: 2_380_000, sessions: 4 },
    { tokens: 1_190_000, sessions: 2 },
    { tokens: 1_910_000, sessions: 3 },
    { tokens: 1_480_000, sessions: 2 },
    { tokens: 2_002_000, sessions: 2 },
  ];
  const codexHist = makeHistory(codex7, 21, 0.7);

  const ag7 = [
    { tokens: 1_840_000, sessions: 3 },
    { tokens: 2_120_000, sessions: 3 },
    { tokens: 3_190_000, sessions: 5 },
    { tokens: 2_480_000, sessions: 4 },
    { tokens: 1_690_000, sessions: 2 },
    { tokens: 2_760_000, sessions: 4 },
    { tokens: 2_378_000, sessions: 3 },
  ];
  const agHist = makeHistory(ag7, 19, 0.9);

  const providers: ProviderView[] = [
    {
      id: 'anthropic',
      name: 'Claude Code',
      poolTag: 'Shared Pool',
      syncMode: 'auto_synced',
      syncLabel: 'Auto-Synced',
      planLabel: 'Pro',
      sessionCountLifetime: claudeHist.reduce((s, d) => s + d.sessions, 0),
      fiveHour: {
        usedPercent: 100,
        resetsAt: inMinutes(102),
        windowMinutes: 300,
        speed: 0,
      },
      weekly: {
        usedPercent: 78,
        resetsAt: inDays(3),
        windowMinutes: 10080,
        speed: 1.6,
      },
      credits: {
        balanceUsd: 14.2,
        usingCredits: true,
      },
      subQuotas: null,
      tokensLifetime: sumTokens(claudeHist),
      sparkline5h: [120, 240, 310, 480, 560, 620, 710, 640, 490, 520],
      burnRateTokensPerHour: 1_100_000,
      status: 'credits',
      dailyHistory: claudeHist,
      activePromo: getActivePromo('anthropic', nowMs),
      hookStatus: { installed: true, lastUpdatedAt: new Date(nowMs - 2 * 60_000).toISOString() },
      limitsUpdatedAt: new Date(nowMs).toISOString(),
      note: 'Demo showcase: limits from the official Claude Code CLI; credit overflow active.',
    },
    {
      id: 'openai',
      name: 'Codex',
      poolTag: 'Shared Pool',
      syncMode: 'auto_synced',
      syncLabel: 'Auto-Synced',
      planLabel: 'Plus',
      sessionCountLifetime: codexHist.reduce((s, d) => s + d.sessions, 0),
      fiveHour: {
        usedPercent: 22,
        resetsAt: inMinutes(55),
        windowMinutes: 300,
        speed: 0.5,
      },
      weekly: {
        usedPercent: 24,
        resetsAt: inDays(1.4),
        windowMinutes: 10080,
        speed: 0.3,
      },
      credits: {
        balanceUsd: 20,
        usingCredits: false,
      },
      subQuotas: null,
      tokensLifetime: sumTokens(codexHist),
      sparkline5h: [40, 80, 120, 140, 160, 130, 180, 210, 190, 150],
      burnRateTokensPerHour: 360_000,
      status: 'healthy',
      dailyHistory: codexHist,
      activePromo: getActivePromo('openai', nowMs),
      hookStatus: null,
      limitsUpdatedAt: new Date(nowMs).toISOString(),
      note: 'Demo showcase: auto-synced rate limits & reset timer from Codex logs.',
    },
    {
      id: 'antigravity',
      name: 'Antigravity',
      poolTag: 'Independent Pool',
      syncMode: 'auto_synced',
      syncLabel: 'Auto-Synced',
      planLabel: 'Pro',
      sessionCountLifetime: agHist.reduce((s, d) => s + d.sessions, 0),
      fiveHour: {
        usedPercent: 86,
        resetsAt: inMinutes(72),
        windowMinutes: 300,
        speed: 1.7,
      },
      weekly: {
        usedPercent: 50,
        resetsAt: inDays(4),
        windowMinutes: 10080,
        speed: 1.1,
      },
      credits: {
        balanceUsd: 10,
        usingCredits: false,
      },
      subQuotas: [
        {
          id: 'gemini',
          label: 'Gemini Models',
          usedPercent: 86,
          resetsAt: inMinutes(72),
          weeklyUsedPercent: 48,
          weeklyResetsAt: inDays(3.5),
          speed: 1.7,
          weeklySpeed: 0.9,
        },
        {
          id: 'claude_gpt',
          label: 'Claude / GPT Models',
          usedPercent: 22,
          resetsAt: inMinutes(245),
          weeklyUsedPercent: 50,
          weeklyResetsAt: inDays(3.2),
          speed: 0.8,
          weeklySpeed: 1.1,
        },
      ],
      tokensLifetime: sumTokens(agHist),
      sparkline5h: [90, 140, 190, 220, 280, 310, 340, 360, 290, 380],
      burnRateTokensPerHour: 680_000,
      status: 'warning',
      dailyHistory: agHist,
      activePromo: getActivePromo('antigravity', nowMs),
      hookStatus: null,
      limitsUpdatedAt: new Date(nowMs).toISOString(),
      note: 'Demo showcase: exact dual sub-quotas via official `agy usage --json` CLI.',
    },
  ];

  return {
    mode: 'demo',
    refreshing: false,
    providers,
    settings,
  };
}
