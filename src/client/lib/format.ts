import type { HealthStatus, ProviderView } from '../../shared/types.js';

export function formatCurrency(value: number | null, masked: boolean): string {
  if (masked) return '$•••';
  if (value === null) return '—';
  if (value >= 1000) return `$${value.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  return `$${value.toFixed(2)}`;
}

export function formatTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(tokens >= 10_000_000 ? 1 : 2)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(tokens >= 100_000 ? 0 : 1)}k`;
  return String(tokens);
}

export function formatTokensCompact(tokens: number): string {
  if (tokens >= 1_000_000) return `${Math.round(tokens / 1_000_000)}M`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}k`;
  return String(tokens);
}

export function formatCountdown(resetsAt: string, nowMs: number): string {
  const diffMs = Date.parse(resetsAt) - nowMs;
  if (diffMs <= 0) return 'Resetting…';
  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) return `Resets in ${days}d ${hours}h`;
  if (hours > 0) return `Resets in ${hours}h ${String(minutes).padStart(2, '0')}m`;
  if (minutes > 0) return `Resets in ${minutes}m ${String(seconds).padStart(2, '0')}s`;
  return `Resets in ${seconds}s`;
}

export function formatEtaMinutes(minutes: number): string {
  const total = Math.max(1, Math.round(minutes));
  const d = Math.floor(total / 1440);
  const h = Math.floor((total % 1440) / 60);
  const m = total % 60;
  if (d > 0) return `~${d}d${h > 0 ? ` ${h}h` : ''} to 100%`;
  if (h > 0) return `~${h}h${m > 0 ? ` ${m}m` : ''} to 100%`;
  return `~${m}m to 100%`;
}

export function formatRelativeTime(iso: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

const LIVE_FOR_MS = 10 * 60_000;

/** Limits count as live only while recent; older ones are shown with their age instead. */
export function getSyncStatus(provider: ProviderView, nowMs: number): { label: string; isLive: boolean } {
  const { limitsUpdatedAt, syncLabel, syncMode } = provider;
  if (limitsUpdatedAt && nowMs - Date.parse(limitsUpdatedAt) > LIVE_FOR_MS) {
    return { label: `Updated ${formatRelativeTime(limitsUpdatedAt, nowMs)}`, isLive: false };
  }
  return { label: syncLabel, isLive: syncMode === 'auto_synced' && limitsUpdatedAt !== null };
}

const DANGER = { dot: 'bg-[#F87171]', border: 'border-[#F87171]/25' };

export const STATUS_COLORS: Record<HealthStatus, { dot: string; border: string }> = {
  credits: DANGER,
  depleted: DANGER,
  warning: { dot: 'bg-[#FBBF24]', border: 'border-[#FBBF24]/25' },
  healthy: { dot: 'bg-[#34D399]', border: 'border-white/10' },
  unknown: { dot: 'bg-zinc-500', border: 'border-white/8' },
};

export function formatShortEndDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
