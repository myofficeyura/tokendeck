import type { HealthStatus } from '../../shared/types.js';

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

export function formatTokensCompact(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0';
  if (tokens >= 1_000_000) return `${Math.round(tokens / 1_000_000)}M`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}k`;
  return String(Math.round(tokens));
}

export function formatCountdown(resetsAt: string | null, nowMs: number): string {
  if (!resetsAt) return 'Starts on first use';
  const targetMs = Date.parse(resetsAt);
  if (!Number.isFinite(targetMs)) return 'Starts on first use';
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

export function formatEtaMinutes(minutes: number): string {
  if (minutes < 60) return `~${Math.max(1, Math.round(minutes))}m to 100%`;
  const totalHours = minutes / 60;
  if (totalHours < 24) {
    const h = Math.floor(totalHours);
    const m = Math.round(minutes % 60);
    return m > 0 ? `~${h}h ${m}m to 100%` : `~${h}h to 100%`;
  }
  const d = Math.floor(totalHours / 24);
  const h = Math.round(totalHours % 24);
  return h > 0 ? `~${d}d ${h}h to 100%` : `~${d}d to 100%`;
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
