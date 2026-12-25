import type { ModelPricingRate, ProviderId, TokenBreakdown } from './types.js';

export const DEFAULT_MODEL_PRICING: Record<string, ModelPricingRate> = {
  'claude-opus': { input: 15, output: 75, cacheRead: 1.5, cacheWrite: 18.75 },
  'claude-sonnet': { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  'claude-haiku': { input: 0.8, output: 4, cacheRead: 0.08, cacheWrite: 1 },
  'gpt-5': { input: 2.5, output: 10, cacheRead: 0.25, cacheWrite: 2.5 },
  'gpt-4o': { input: 2.5, output: 10, cacheRead: 1.25, cacheWrite: 2.5 },
  'codex-default': { input: 2, output: 8, cacheRead: 0.2, cacheWrite: 2 },
  'o3': { input: 10, output: 40, cacheRead: 2.5, cacheWrite: 10 },
  'gemini-pro': { input: 1.25, output: 10, cacheRead: 0.31, cacheWrite: 1.25 },
  'gemini-flash': { input: 0.3, output: 2.5, cacheRead: 0.075, cacheWrite: 0.3 },
};

export const DEFAULT_MONTHLY_SUB_USD: Record<ProviderId, number> = {
  anthropic: 20,
  openai: 20,
  antigravity: 20,
  gemini: 20,
};

export const DEFAULT_FIVE_HOUR_QUOTA_USD: Record<ProviderId, number> = {
  anthropic: 12,
  openai: 10,
  antigravity: 10,
  gemini: 8,
};

export function resolvePricingKey(modelName: string | null | undefined, providerId: ProviderId): string {
  const m = (modelName ?? '').toLowerCase();
  if (m.includes('opus')) return 'claude-opus';
  if (m.includes('sonnet')) return 'claude-sonnet';
  if (m.includes('haiku')) return 'claude-haiku';
  if (m.includes('o3') || m.includes('o4')) return 'o3';
  if (m.includes('gpt-5') || m.includes('codex')) return m.includes('codex') ? 'codex-default' : 'gpt-5';
  if (m.includes('gpt-4')) return 'gpt-4o';
  if (m.includes('gemini') && m.includes('flash')) return 'gemini-flash';
  if (m.includes('gemini')) return 'gemini-pro';

  if (providerId === 'anthropic') return 'claude-sonnet';
  if (providerId === 'openai') return 'codex-default';
  if (providerId === 'antigravity') return 'gemini-pro';
  return 'gemini-pro';
}

export function estimateApiCostUsd(
  tokens: TokenBreakdown,
  modelName: string | null | undefined,
  providerId: ProviderId,
  pricing: Record<string, ModelPricingRate> = DEFAULT_MODEL_PRICING,
): number {
  const key = resolvePricingKey(modelName, providerId);
  const rate = pricing[key] ?? DEFAULT_MODEL_PRICING[key] ?? DEFAULT_MODEL_PRICING['claude-sonnet'];

  const inputCost = (Math.max(0, tokens.input) / 1_000_000) * rate.input;
  const outputCost = (Math.max(0, tokens.output) / 1_000_000) * rate.output;
  const cacheReadCost = (Math.max(0, tokens.cacheRead) / 1_000_000) * rate.cacheRead;
  const cacheWriteCost = (Math.max(0, tokens.cacheWrite) / 1_000_000) * rate.cacheWrite;

  return Number((inputCost + outputCost + cacheReadCost + cacheWriteCost).toFixed(4));
}

export function emptyTokenBreakdown(): TokenBreakdown {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
}

export function addTokenBreakdown(target: TokenBreakdown, delta: Partial<TokenBreakdown>): void {
  const input = Math.max(0, delta.input ?? 0);
  const output = Math.max(0, delta.output ?? 0);
  const cacheRead = Math.max(0, delta.cacheRead ?? 0);
  const cacheWrite = Math.max(0, delta.cacheWrite ?? 0);
  target.input += input;
  target.output += output;
  target.cacheRead += cacheRead;
  target.cacheWrite += cacheWrite;
  target.total += delta.total !== undefined ? Math.max(0, delta.total) : input + output + cacheRead + cacheWrite;
}
