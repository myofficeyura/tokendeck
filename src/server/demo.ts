import type {
  AppSettings,
  DailyActivity,
  DashboardResponse,
  ProviderView,
} from '../shared/types.js';
import { getActivePromo } from '../shared/promos.js';
import { toLocalDateKey } from './adapters/utils.js';
import { STATE_FILE } from './store.js';

function makeDaily(
  nowMs: number,
  rows: Array<{ tokens: number; sessions: number }>,
): DailyActivity[] {
  return rows.map((row, idx) => {
    const offset = 6 - idx;
    const d = new Date(nowMs);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - offset);
    return {
      date: toLocalDateKey(d.getTime()),
      ...row,
    };
  });
}

function makeHistory(
  nowMs: number,
  recent7: Array<{ tokens: number; sessions: number }>,
  olderDaysCount: number,
  scale: number,
): DailyActivity[] {
  const older: DailyActivity[] = [];
  for (let i = olderDaysCount; i >= 1; i--) {
    const offset = 6 + i;
    const d = new Date(nowMs);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - offset);
    const wave = 0.55 + ((i * 7) % 10) * 0.08;
    const tokens = Math.round(2_400_000 * scale * wave);
    const sessions = Math.max(1, Math.round(3 * scale * wave));
    older.push({
      date: toLocalDateKey(d.getTime()),
      tokens,
      sessions,
    });
  }
  return [...older, ...makeDaily(nowMs, recent7)];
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

export function buildDemoDashboard(settings: AppSettings, nowMs = Date.now()): DashboardResponse {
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
  const claudeHist = makeHistory(nowMs, claude7, 25, 1.4);

  const codex7 = [
    { tokens: 1_220_000, sessions: 2 },
    { tokens: 1_640_000, sessions: 3 },
    { tokens: 2_380_000, sessions: 4 },
    { tokens: 1_190_000, sessions: 2 },
    { tokens: 1_910_000, sessions: 3 },
    { tokens: 1_480_000, sessions: 2 },
    { tokens: 2_002_000, sessions: 2 },
  ];
  const codexHist = makeHistory(nowMs, codex7, 21, 0.7);

  const ag7 = [
    { tokens: 1_840_000, sessions: 3 },
    { tokens: 2_120_000, sessions: 3 },
    { tokens: 3_190_000, sessions: 5 },
    { tokens: 2_480_000, sessions: 4 },
    { tokens: 1_690_000, sessions: 2 },
    { tokens: 2_760_000, sessions: 4 },
    { tokens: 2_378_000, sessions: 3 },
  ];
  const agHist = makeHistory(nowMs, ag7, 19, 0.9);

  const providers: ProviderView[] = [
    {
      id: 'anthropic',
      name: 'Claude Code',
      subtitle: 'Claude + Claude Code',
      poolType: 'shared',
      poolTag: 'Shared Pool',
      syncMode: 'auto_synced',
      syncLabel: 'Auto-Synced',
      planLabel: 'Pro',
      detected: true,
      pathsChecked: ['~/.claude/projects'],
      matchedPath: '~/.claude/projects',
      filesScanned: 42,
      sessionCount7d: 29,
      sessionCountLifetime: claudeHist.reduce((s, d) => s + d.sessions, 0),
      lastActivityAt: new Date(nowMs - 2 * 60_000).toISOString(),
      fiveHour: {
        usedPercent: 100,
        resetsAt: inMinutes(102),
        estimatedQuotaUsd: null,
        windowMinutes: 300,
      },
      weekly: {
        usedPercent: 78,
        resetsAt: inDays(3),
        estimatedQuotaUsd: null,
        windowMinutes: 10080,
      },
      credits: {
        balanceUsd: 14.2,
        hasCredits: true,
        usingCredits: true,
      },
      subQuotas: null,
      tokens5h: {
        input: 412_000,
        output: 68_500,
        cacheRead: 3_420_000,
        cacheWrite: 295_000,
        total: 4_195_500,
      },
      tokens7d: {
        input: 2_840_000,
        output: 410_000,
        cacheRead: 22_900_000,
        cacheWrite: 1_940_000,
        total: 28_090_000,
      },
      tokensLifetime: sumTokens(claudeHist),
      sparkline5h: [120, 240, 310, 480, 560, 620, 710, 640, 490, 520],
      burnRateTokensPerHour: 1_100_000,
      paceLabel: 'Overflow active · burning extra credits',
      status: 'credits',
      topModel: 'claude-opus-5-5',
      daily7d: makeDaily(nowMs, claude7),
      dailyHistory: claudeHist,
      manualUpdatedAt: null,
      activePromo: getActivePromo('anthropic', settings.promos, nowMs),
      hookStatus: { installed: true, hasLiveData: true, lastUpdatedAt: new Date(nowMs - 2 * 60_000).toISOString() },
      note: 'Demo showcase: official statusLine hook auto-synced; credit overflow active.',
    },
    {
      id: 'openai',
      name: 'Codex',
      subtitle: 'ChatGPT + Codex',
      poolType: 'shared',
      poolTag: 'Shared Pool',
      syncMode: 'auto_synced',
      syncLabel: 'Auto-Synced',
      planLabel: 'Plus',
      detected: true,
      pathsChecked: ['~/.codex/sessions'],
      matchedPath: '~/.codex/sessions',
      filesScanned: 28,
      sessionCount7d: 18,
      sessionCountLifetime: codexHist.reduce((s, d) => s + d.sessions, 0),
      lastActivityAt: new Date(nowMs - 14 * 60_000).toISOString(),
      fiveHour: {
        usedPercent: 22,
        resetsAt: inMinutes(55),
        estimatedQuotaUsd: null,
        windowMinutes: 300,
      },
      weekly: {
        usedPercent: 24,
        resetsAt: inDays(1.4),
        estimatedQuotaUsd: null,
        windowMinutes: 10080,
      },
      credits: {
        balanceUsd: 20,
        hasCredits: true,
        usingCredits: false,
      },
      subQuotas: null,
      tokens5h: {
        input: 194_000,
        output: 24_200,
        cacheRead: 1_240_000,
        cacheWrite: 42_000,
        total: 1_500_200,
      },
      tokens7d: {
        input: 1_450_000,
        output: 192_000,
        cacheRead: 9_800_000,
        cacheWrite: 380_000,
        total: 11_822_000,
      },
      tokensLifetime: sumTokens(codexHist),
      sparkline5h: [40, 80, 120, 140, 160, 130, 180, 210, 190, 150],
      burnRateTokensPerHour: 360_000,
      paceLabel: 'Ample runway in rolling window',
      status: 'healthy',
      topModel: 'gpt-5-codex',
      daily7d: makeDaily(nowMs, codex7),
      dailyHistory: codexHist,
      manualUpdatedAt: null,
      activePromo: getActivePromo('openai', settings.promos, nowMs),
      hookStatus: null,
      note: 'Demo showcase: auto-synced rate limits & reset timer from Codex logs.',
    },
    {
      id: 'antigravity',
      name: 'Antigravity',
      subtitle: 'Gemini & Claude/GPT pools',
      poolType: 'independent',
      poolTag: 'Independent Pool',
      syncMode: 'auto_synced',
      syncLabel: 'Auto-Synced',
      planLabel: 'Pro',
      detected: true,
      pathsChecked: ['~/.gemini/antigravity'],
      matchedPath: 'agy usage --json',
      filesScanned: 64,
      sessionCount7d: 24,
      sessionCountLifetime: agHist.reduce((s, d) => s + d.sessions, 0),
      lastActivityAt: new Date(nowMs - 4 * 60_000).toISOString(),
      fiveHour: {
        usedPercent: 86,
        resetsAt: inMinutes(72),
        estimatedQuotaUsd: null,
        windowMinutes: 300,
      },
      weekly: {
        usedPercent: 50,
        resetsAt: inDays(4),
        estimatedQuotaUsd: null,
        windowMinutes: 10080,
      },
      credits: {
        balanceUsd: 10,
        hasCredits: true,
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
          estimatedQuotaUsd: null,
          status: 'warning',
          paceLabel: '14% left in 5h window',
        },
        {
          id: 'claude_gpt',
          label: 'Claude / GPT Models',
          usedPercent: 22,
          resetsAt: inMinutes(245),
          weeklyUsedPercent: 50,
          weeklyResetsAt: inDays(3.2),
          estimatedQuotaUsd: null,
          status: 'healthy',
          paceLabel: '78% left in 5h window',
        },
      ],
      tokens5h: {
        input: 310_000,
        output: 44_000,
        cacheRead: 1_900_000,
        cacheWrite: 120_000,
        total: 2_374_000,
      },
      tokens7d: {
        input: 2_010_000,
        output: 268_000,
        cacheRead: 13_400_000,
        cacheWrite: 780_000,
        total: 16_458_000,
      },
      tokensLifetime: sumTokens(agHist),
      sparkline5h: [90, 140, 190, 220, 280, 310, 340, 360, 290, 380],
      burnRateTokensPerHour: 680_000,
      paceLabel: 'Gemini 86% (warning) · Claude/GPT 22% ready',
      status: 'warning',
      topModel: 'gemini-neon',
      daily7d: makeDaily(nowMs, ag7),
      dailyHistory: agHist,
      manualUpdatedAt: null,
      activePromo: getActivePromo('antigravity', settings.promos, nowMs),
      hookStatus: null,
      note: 'Demo showcase: exact dual sub-quotas via official `agy usage --json` CLI.',
    },
  ];

  return {
    mode: 'demo',
    generatedAt: new Date(nowMs).toISOString(),
    providers,
    settings,
    dataFilePath: STATE_FILE,
  };
}
