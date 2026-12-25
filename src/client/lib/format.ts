import type { DisplayMode, HealthStatus } from '../../shared/types.js';

export function formatCurrency(value: number | null | undefined, masked = false): string {
  if (masked) return '$•••';
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (value >= 1000) return `$${value.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  return `$${value.toFixed(2)}`;
}

export function formatTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0';
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(tokens >= 10_000_000 ? 1 : 2)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(tokens >= 100_000 ? 0 : 1)}k`;
  return String(Math.round(tokens));
}

export function formatCountdown(resetsAt: string | null, nowMs: number): string {
  if (!resetsAt) return 'Window clear';
  const targetMs = Date.parse(resetsAt);
  if (!Number.isFinite(targetMs)) return 'Window clear';
  const diffMs = targetMs - nowMs;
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

export function formatRelativeTime(iso: string | null, nowMs: number): string {
  if (!iso) return 'Never';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Never';
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

export function formatQuotaMetric(opts: {
  usedPercent: number | null;
  estimatedQuotaUsd: number | null;
  creditsBalanceUsd?: number | null;
  usingCredits?: boolean;
  displayMode: DisplayMode;
  privacyShield: boolean;
}): string {
  const {
    usedPercent,
    estimatedQuotaUsd,
    creditsBalanceUsd,
    usingCredits,
    displayMode,
    privacyShield,
  } = opts;

  if (displayMode === 'compact') {
    if (usingCredits) return 'Credits';
    if (usedPercent === null) return '—';
    return `${Math.max(0, 100 - usedPercent)}%`;
  }

  if (usingCredits) {
    const creditText =
      creditsBalanceUsd !== null && creditsBalanceUsd !== undefined
        ? `${formatCurrency(creditsBalanceUsd, privacyShield)} left`
        : 'Active';
    if (displayMode === 'percent') return '0% sub left';
    if (displayMode === 'dollars') return creditText;
    return `${creditText} · 0% sub`;
  }

  if (usedPercent === null) return 'Not synced';

  const remainingPct = Math.max(0, 100 - usedPercent);
  const hasUsd = estimatedQuotaUsd !== null && estimatedQuotaUsd > 0;
  const remainingUsd = hasUsd ? (estimatedQuotaUsd! * remainingPct) / 100 : null;

  if (displayMode === 'percent') {
    return `${remainingPct}% left`;
  }
  if (displayMode === 'dollars') {
    return remainingUsd !== null ? `${formatCurrency(remainingUsd, privacyShield)} left` : `${remainingPct}% left`;
  }
  // Default: 'both'
  if (remainingUsd !== null) {
    return `${formatCurrency(remainingUsd, privacyShield)} left · ${remainingPct}%`;
  }
  return `${remainingPct}% left`;
}

export function statusColorClasses(status: HealthStatus): {
  bar: string;
  text: string;
  dot: string;
  badgeBg: string;
  border: string;
} {
  switch (status) {
    case 'credits':
    case 'depleted':
      return {
        bar: 'bg-[#F87171]',
        text: 'text-[#F87171]',
        dot: 'bg-[#F87171]',
        badgeBg: 'bg-[#F87171]/12 border-[#F87171]/25 text-[#FCA5A5]',
        border: 'border-[#F87171]/25',
      };
    case 'warning':
      return {
        bar: 'bg-[#FBBF24]',
        text: 'text-[#FBBF24]',
        dot: 'bg-[#FBBF24]',
        badgeBg: 'bg-[#FBBF24]/12 border-[#FBBF24]/25 text-[#FDE68A]',
        border: 'border-[#FBBF24]/25',
      };
    case 'healthy':
      return {
        bar: 'bg-[#34D399]',
        text: 'text-[#34D399]',
        dot: 'bg-[#34D399]',
        badgeBg: 'bg-[#34D399]/10 border-[#34D399]/20 text-[#6EE7B7]',
        border: 'border-white/10',
      };
    default:
      return {
        bar: 'bg-zinc-600',
        text: 'text-zinc-400',
        dot: 'bg-zinc-500',
        badgeBg: 'bg-white/5 border-white/10 text-zinc-400',
        border: 'border-white/8',
      };
  }
}

export function formatShortEndDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function formatPromoEndsIn(iso: string, nowMs: number): string {
  const targetMs = Date.parse(iso);
  if (!Number.isFinite(targetMs)) return '';
  const diffMs = targetMs - nowMs;
  const short = formatShortEndDate(iso);
  if (diffMs <= 0) return `ended ${short}`;
  const totalHours = Math.floor(diffMs / 3_600_000);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0) return `ends ${short} · ${days}d ${hours}h left`;
  return `ends ${short} · ${hours}h left`;
}

export function isoToDatetimeLocalValue(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
