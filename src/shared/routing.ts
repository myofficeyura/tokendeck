import type {
  HealthStatus,
  ProviderView,
  RoutingRecommendation,
  RoutingRule,
} from './types.js';

export const DEFAULT_ROUTING_RULES: RoutingRule[] = [
  {
    taskId: 'coding',
    label: 'Coding',
    primaryTool: 'Claude Code',
    primaryProvider: 'anthropic',
    fallbacks: [
      { tool: 'Codex', provider: 'openai' },
      { tool: 'Antigravity (Claude/GPT)', provider: 'antigravity', subQuota: 'claude_gpt' },
      { tool: 'Gemini', provider: 'gemini' },
    ],
  },
  {
    taskId: 'ui_ux',
    label: 'UI / UX',
    primaryTool: 'Antigravity',
    primaryProvider: 'antigravity',
    primarySubQuota: 'gemini',
    fallbacks: [
      { tool: 'Antigravity (Claude/GPT)', provider: 'antigravity', subQuota: 'claude_gpt' },
      { tool: 'Claude Code', provider: 'anthropic' },
      { tool: 'Gemini', provider: 'gemini' },
    ],
  },
  {
    taskId: 'brainstorming',
    label: 'Brainstorming',
    primaryTool: 'ChatGPT',
    primaryProvider: 'openai',
    fallbacks: [
      { tool: 'Gemini', provider: 'gemini' },
      { tool: 'Claude', provider: 'anthropic' },
      { tool: 'Antigravity', provider: 'antigravity', subQuota: 'gemini' },
    ],
  },
  {
    taskId: 'research',
    label: 'Research & Long Context',
    primaryTool: 'Gemini',
    primaryProvider: 'gemini',
    fallbacks: [
      { tool: 'Antigravity (Gemini)', provider: 'antigravity', subQuota: 'gemini' },
      { tool: 'ChatGPT', provider: 'openai' },
      { tool: 'Claude', provider: 'anthropic' },
    ],
  },
];

interface PoolReadiness {
  status: HealthStatus;
  remainingPercent: number | null;
  resetsAt: string | null;
  usingCredits: boolean;
}

function getPoolReadiness(
  providers: ProviderView[],
  providerId: string,
  subQuotaId?: string,
): PoolReadiness {
  const provider = providers.find((p) => p.id === providerId);
  if (!provider) {
    return { status: 'unknown', remainingPercent: null, resetsAt: null, usingCredits: false };
  }

  if (subQuotaId && provider.subQuotas) {
    const sub = provider.subQuotas.find((s) => s.id === subQuotaId);
    if (sub) {
      const remaining = sub.usedPercent === null ? null : Math.max(0, 100 - sub.usedPercent);
      return {
        status: provider.credits.usingCredits ? 'credits' : sub.status,
        remainingPercent: remaining,
        resetsAt: sub.resetsAt ?? provider.fiveHour.resetsAt,
        usingCredits: provider.credits.usingCredits,
      };
    }
  }

  // For Antigravity without a specific subQuota, pick the healthier sub-quota
  if (!subQuotaId && provider.subQuotas && provider.subQuotas.length > 0) {
    const sorted = [...provider.subQuotas].sort((a, b) => (a.usedPercent ?? 50) - (b.usedPercent ?? 50));
    const best = sorted[0];
    const remaining = best.usedPercent === null ? null : Math.max(0, 100 - best.usedPercent);
    return {
      status: provider.credits.usingCredits ? 'credits' : best.status,
      remainingPercent: remaining,
      resetsAt: best.resetsAt ?? provider.fiveHour.resetsAt,
      usingCredits: provider.credits.usingCredits,
    };
  }

  const remaining =
    provider.fiveHour.usedPercent === null ? null : Math.max(0, 100 - provider.fiveHour.usedPercent);

  return {
    status: provider.status,
    remainingPercent: remaining,
    resetsAt: provider.fiveHour.resetsAt,
    usingCredits: provider.credits.usingCredits,
  };
}

function isAvailable(pool: PoolReadiness): boolean {
  if (pool.usingCredits) return false;
  if (pool.status === 'depleted' || pool.status === 'credits') return false;
  if (pool.remainingPercent !== null && pool.remainingPercent <= 0) return false;
  return true;
}

export function computeRoutingRecommendations(
  rules: RoutingRule[],
  providers: ProviderView[],
): RoutingRecommendation[] {
  return rules.map((rule) => {
    const primary = getPoolReadiness(providers, rule.primaryProvider, rule.primarySubQuota);

    if (isAvailable(primary)) {
      const reason =
        primary.remainingPercent === null
          ? 'Primary ready (sync quota for exact %)'
          : primary.status === 'warning'
            ? `${primary.remainingPercent}% left — nearing 85% threshold`
            : `${primary.remainingPercent}% left in rolling 5h window`;

      return {
        taskId: rule.taskId,
        label: rule.label,
        recommendedTool: rule.primaryTool,
        recommendedProvider: rule.primaryProvider,
        recommendedSubQuota: rule.primarySubQuota,
        recommendedRemainingPercent: primary.remainingPercent,
        recommendedStatus: primary.status,
        isFallback: false,
        primaryTool: rule.primaryTool,
        primaryProvider: rule.primaryProvider,
        primaryStatus: primary.status,
        primaryResetsAt: primary.resetsAt,
        reason,
      };
    }

    // Primary is depleted or burning paid credits — pick the best available fallback
    let chosen = null;
    for (const fb of rule.fallbacks) {
      const candidate = getPoolReadiness(providers, fb.provider, fb.subQuota);
      if (isAvailable(candidate)) {
        if (!chosen || (candidate.remainingPercent ?? 50) > (chosen.pool.remainingPercent ?? 50)) {
          chosen = { fb, pool: candidate };
          // Prefer user's fallback order if the first healthy fallback has >= 35% left
          if ((candidate.remainingPercent ?? 100) >= 35 && candidate.status !== 'warning') {
            break;
          }
        }
      }
    }

    if (chosen) {
      const primaryState = primary.usingCredits ? 'burning credits' : 'depleted';
      const remainingText =
        chosen.pool.remainingPercent === null
          ? 'ready to use'
          : `${chosen.pool.remainingPercent}% left`;

      return {
        taskId: rule.taskId,
        label: rule.label,
        recommendedTool: chosen.fb.tool,
        recommendedProvider: chosen.fb.provider,
        recommendedSubQuota: chosen.fb.subQuota,
        recommendedRemainingPercent: chosen.pool.remainingPercent,
        recommendedStatus: chosen.pool.status,
        isFallback: true,
        primaryTool: rule.primaryTool,
        primaryProvider: rule.primaryProvider,
        primaryStatus: primary.status,
        primaryResetsAt: primary.resetsAt,
        reason: `${rule.primaryTool} ${primaryState} — switched to ${chosen.fb.tool} (${remainingText})`,
      };
    }

    return {
      taskId: rule.taskId,
      label: rule.label,
      recommendedTool: rule.primaryTool,
      recommendedProvider: rule.primaryProvider,
      recommendedSubQuota: rule.primarySubQuota,
      recommendedRemainingPercent: 0,
      recommendedStatus: primary.status,
      isFallback: false,
      primaryTool: rule.primaryTool,
      primaryProvider: rule.primaryProvider,
      primaryStatus: primary.status,
      primaryResetsAt: primary.resetsAt,
      reason: 'All configured pools are depleted or on credit overflow',
    };
  });
}
