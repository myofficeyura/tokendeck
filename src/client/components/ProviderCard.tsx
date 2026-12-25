import { ChevronRight, Plug } from 'lucide-react';
import type { ProviderView } from '../../shared/types.js';
import {
  formatCountdown,
  formatCurrency,
  formatShortEndDate,
  formatTokens,
  statusColorClasses,
} from '../lib/format.js';

interface ProviderCardProps {
  provider: ProviderView;
  privacyShield: boolean;
  isDemo: boolean;
  nowMs: number;
  installingHook?: boolean;
  onOpen: (provider: ProviderView) => void;
  onInstallClaudeHook?: () => void;
}

export function ProviderCard({
  provider,
  privacyShield,
  isDemo,
  nowMs,
  installingHook,
  onOpen,
  onInstallClaudeHook,
}: ProviderCardProps) {
  const colors = statusColorClasses(provider.status);
  const hasSubQuotas = Array.isArray(provider.subQuotas) && provider.subQuotas.length > 0;
  const used5h = provider.fiveHour.usedPercent;
  const left5h = used5h === null ? null : Math.max(0, 100 - used5h);
  const leftWk =
    provider.weekly.usedPercent === null ? null : Math.max(0, 100 - provider.weekly.usedPercent);

  const isClaudeAwaitingHook = !isDemo && provider.id === 'anthropic' && used5h === null;
  const showGreenSync = provider.syncMode === 'auto_synced' || provider.syncLabel === 'Live';

  const lifetimeBadge = `${formatTokens(provider.tokensLifetime.total)} tok · ${provider.sessionCountLifetime} sess`;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(provider)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(provider);
        }
      }}
      className={`group cursor-pointer rounded-2xl border bg-[#111114] p-5 transition-all hover:bg-[#15151A] focus:outline-none focus:ring-1 focus:ring-zinc-600 ${colors.border}`}
    >
      {/* Top Row */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              provider.status === 'unknown' && showGreenSync ? 'bg-[#34D399]' : colors.dot
            }`}
            aria-hidden="true"
          />
          <h2 className="text-[16px] font-semibold tracking-tight text-zinc-50">
            {provider.name}
          </h2>
          {provider.activePromo && (
            <span
              title={`${provider.activePromo.label} — reverts to 1x after ${formatShortEndDate(provider.activePromo.endsAt)}`}
              className="rounded border border-[#34D399]/30 bg-[#34D399]/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#6EE7B7]"
            >
              {provider.activePromo.multiplier}x · {formatShortEndDate(provider.activePromo.endsAt)}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span
            className={`font-mono text-[10.5px] ${
              showGreenSync ? 'text-[#6EE7B7]' : 'text-zinc-500'
            }`}
          >
            {provider.syncLabel}
          </span>
          <ChevronRight className="h-4 w-4 text-zinc-600 transition-transform group-hover:translate-x-0.5 group-hover:text-zinc-300" />
        </div>
      </div>

      {/* Main Content: Exact Remaining % & Clean Bar */}
      {hasSubQuotas ? (
        <div className="mt-4 space-y-4">
          {provider.subQuotas!.map((sub) => {
            const subColors = statusColorClasses(sub.status);
            const subLeft = sub.usedPercent === null ? null : Math.max(0, 100 - sub.usedPercent);
            const subWkLeft =
              typeof sub.weeklyUsedPercent === 'number'
                ? Math.max(0, 100 - sub.weeklyUsedPercent)
                : null;
            return (
              <div key={sub.id} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-400">{sub.label}</span>
                  <div className="flex items-baseline gap-1">
                    <span
                      className={`font-mono text-2xl font-semibold tracking-tight tabular-nums ${
                        sub.status === 'healthy' ? 'text-zinc-50' : subColors.text
                      }`}
                    >
                      {subLeft === null ? '—' : `${subLeft}%`}
                    </span>
                    {subLeft !== null && <span className="font-mono text-[11px] text-zinc-500">left</span>}
                  </div>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.07]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      subLeft === null ? 'bg-zinc-800' : subColors.bar
                    }`}
                    style={{ width: `${subLeft ?? 0}%` }}
                  />
                </div>
                <div className="flex items-center justify-between font-mono text-[11px] text-zinc-500 tabular-nums">
                  <span>{sub.resetsAt ? formatCountdown(sub.resetsAt, nowMs) : 'Full'}</span>
                  {subWkLeft !== null && <span>Weekly: {subWkLeft}% left</span>}
                </div>
              </div>
            );
          })}
          {/* Lifetime Tokens & Sessions bottom-right */}
          <div className="flex justify-end border-t border-white/6 pt-2.5">
            <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
              {lifetimeBadge}
            </span>
          </div>
        </div>
      ) : isClaudeAwaitingHook ? (
        <div className="mt-4 space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-mono text-lg font-semibold text-zinc-200">
                {provider.hookStatus?.installed ? 'Live sync active' : 'Live sync not connected'}
              </p>
              <p className="mt-0.5 text-xs text-zinc-500">
                {provider.hookStatus?.installed
                  ? 'Exact % updates automatically on your next Claude Code prompt.'
                  : 'Uses Claude Code’s official statusLine hook — zero cookies.'}
              </p>
            </div>
            {!provider.hookStatus?.installed && (
              <button
                type="button"
                disabled={installingHook}
                onClick={(e) => {
                  e.stopPropagation();
                  onInstallClaudeHook?.();
                }}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-zinc-100 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white disabled:opacity-60"
              >
                <Plug className="h-3.5 w-3.5" />
                <span>{installingHook ? 'Connecting…' : 'Enable Live Sync'}</span>
              </button>
            )}
          </div>
          <div className="flex justify-end border-t border-white/6 pt-2.5">
            <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
              {lifetimeBadge}
            </span>
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            {provider.credits.usingCredits ? (
              <div className="flex items-baseline gap-2">
                <span
                  className={`font-mono text-3xl font-semibold tracking-tight text-[#F87171] tabular-nums ${
                    privacyShield ? 'privacy-blur' : 'privacy-clear'
                  }`}
                >
                  {provider.credits.balanceUsd !== null
                    ? formatCurrency(provider.credits.balanceUsd, privacyShield)
                    : '0%'}
                </span>
                <span className="font-mono text-xs font-medium text-[#FCA5A5]">using credits</span>
              </div>
            ) : (
              <div className="flex items-baseline gap-1.5">
                <span
                  className={`font-mono text-3xl font-semibold tracking-tight tabular-nums ${
                    provider.status === 'healthy' ? 'text-zinc-50' : colors.text
                  }`}
                >
                  {left5h === null ? '—' : `${left5h}%`}
                </span>
                {left5h !== null && <span className="font-mono text-xs text-zinc-500">left</span>}
              </div>
            )}

            {leftWk !== null && (
              <span className="font-mono text-xs text-zinc-400 tabular-nums">
                Weekly: {leftWk}% left
              </span>
            )}
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.07]">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                left5h === null ? 'bg-zinc-800' : colors.bar
              }`}
              style={{ width: `${left5h ?? 0}%` }}
            />
          </div>

          <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-zinc-500 tabular-nums">
            <span>
              {provider.fiveHour.resetsAt
                ? formatCountdown(provider.fiveHour.resetsAt, nowMs)
                : 'Full capacity'}
            </span>
            <span>{lifetimeBadge}</span>
          </div>
        </div>
      )}
    </div>
  );
}
