import { AlertTriangle, CheckCircle2, FolderOpen, Plug, Sliders } from 'lucide-react';
import type { DisplayMode, ProviderView } from '../../shared/types.js';
import {
  formatCountdown,
  formatCurrency,
  formatPromoEndsIn,
  formatQuotaMetric,
  formatShortEndDate,
  formatTokens,
  statusColorClasses,
} from '../lib/format.js';
import { Sparkline } from './Sparkline.js';

interface ProviderCardProps {
  provider: ProviderView;
  globalDisplayMode: DisplayMode;
  privacyShield: boolean;
  isDemo: boolean;
  nowMs: number;
  installingHook?: boolean;
  onSync: (provider: ProviderView) => void;
  onInstallClaudeHook?: () => void;
}

export function ProviderCard({
  provider,
  globalDisplayMode,
  privacyShield,
  isDemo,
  nowMs,
  installingHook,
  onSync,
  onInstallClaudeHook,
}: ProviderCardProps) {
  const mode = provider.displayModeOverride ?? globalDisplayMode;
  const isCompact = mode === 'compact';
  const colors = statusColorClasses(provider.status);
  const sparkColor =
    provider.status === 'credits' || provider.status === 'depleted'
      ? '#F87171'
      : provider.status === 'warning'
        ? '#FBBF24'
        : '#34D399';

  const hasSubQuotas = Array.isArray(provider.subQuotas) && provider.subQuotas.length > 0;
  const fiveHourPct = provider.fiveHour.usedPercent;
  const weeklyPct = provider.weekly.usedPercent;

  const isClaudeAwaitingHook =
    !isDemo && provider.id === 'anthropic' && fiveHourPct === null;
  const needsSetupPrompt =
    !isDemo && !isClaudeAwaitingHook && !provider.detected && fiveHourPct === null;

  return (
    <article
      className={`flex flex-col rounded-xl border bg-[#111114] p-5 transition-colors ${colors.border}`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="text-[16px] font-semibold tracking-tight text-zinc-50">
              {provider.name}
            </h3>
            {provider.planLabel && (
              <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-300">
                {provider.planLabel}
              </span>
            )}
            {provider.activePromo && (
              <span
                title={`${provider.activePromo.label}: usage counts as 1/${provider.activePromo.multiplier}x toward limits (${formatPromoEndsIn(provider.activePromo.endsAt, nowMs)}). Reverts to 1x automatically.`}
                className="rounded border border-[#34D399]/30 bg-[#34D399]/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#6EE7B7]"
              >
                {provider.activePromo.multiplier}x · {formatShortEndDate(provider.activePromo.endsAt)}
              </span>
            )}
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-zinc-500">
            <span className="whitespace-nowrap">{provider.subtitle}</span>
            <span className="text-zinc-700">·</span>
            <span className="whitespace-nowrap font-mono text-[10px] text-zinc-400">{provider.poolTag}</span>
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] ${
              provider.syncMode === 'auto_synced'
                ? 'border-[#34D399]/25 bg-[#34D399]/10 text-[#6EE7B7]'
                : provider.syncLabel === 'Hook Ready'
                  ? 'border-[#FBBF24]/25 bg-[#FBBF24]/10 text-[#FDE68A]'
                  : 'border-white/10 bg-white/[0.04] text-zinc-300'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                provider.syncMode === 'auto_synced'
                  ? 'bg-[#34D399]'
                  : provider.syncLabel === 'Hook Ready'
                    ? 'bg-[#FBBF24]'
                    : 'bg-zinc-400'
              }`}
            />
            {provider.syncLabel}
          </span>
          <button
            type="button"
            onClick={() => onSync(provider)}
            title={`Calibrate or override ${provider.name}`}
            aria-label={`Sync ${provider.name}`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-[#18181B] text-zinc-400 transition-colors hover:text-zinc-100"
          >
            <Sliders className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Extra Credits Active Alert Banner */}
      {provider.credits.usingCredits && (
        <div className="mt-3.5 flex items-center justify-between gap-2 rounded-lg border border-[#F87171]/30 bg-[#F87171]/10 px-3 py-2">
          <div className="flex items-center gap-2 text-xs font-medium text-[#FCA5A5]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#F87171]" />
            <span>Using Credits</span>
          </div>
          <span
            className={`font-mono text-xs font-medium text-[#FCA5A5] tabular-nums ${
              privacyShield ? 'privacy-blur' : 'privacy-clear'
            }`}
          >
            {provider.credits.balanceUsd !== null
              ? `${formatCurrency(provider.credits.balanceUsd, privacyShield)} left`
              : 'Paid overflow active'}
          </span>
        </div>
      )}

      {/* Main Quota Bars */}
      <div className="mt-4 space-y-3.5">
        {hasSubQuotas ? (
          provider.subQuotas!.map((sub) => {
            const subColors = statusColorClasses(sub.status);
            const pct = sub.usedPercent ?? 0;
            return (
              <div key={sub.id} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-200">{sub.label}</span>
                  <span
                    className={`font-mono text-xs font-medium tabular-nums ${
                      sub.status === 'healthy' ? 'text-zinc-200' : subColors.text
                    } ${privacyShield && mode === 'dollars' ? 'privacy-blur' : 'privacy-clear'}`}
                  >
                    {formatQuotaMetric({
                      usedPercent: sub.usedPercent,
                      estimatedQuotaUsd: sub.estimatedQuotaUsd,
                      displayMode: mode,
                      privacyShield,
                    })}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.07]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      sub.usedPercent === null ? 'bg-zinc-700' : subColors.bar
                    }`}
                    style={{
                      width: `${sub.usedPercent === null ? 0 : Math.min(100, Math.max(pct > 0 ? 2 : 0, pct))}%`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] text-zinc-500 tabular-nums">
                  <span>{formatCountdown(sub.resetsAt, nowMs)}</span>
                  {!isCompact && typeof sub.weeklyUsedPercent === 'number' && (
                    <span className="text-zinc-400">Wk: {sub.weeklyUsedPercent}% used</span>
                  )}
                </div>
              </div>
            );
          })
        ) : (
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-medium text-zinc-300">5-hour rolling window</span>
              <span
                className={`font-mono text-xs font-medium tabular-nums ${
                  provider.status === 'healthy' ? 'text-zinc-100' : colors.text
                } ${privacyShield && mode === 'dollars' ? 'privacy-blur' : 'privacy-clear'}`}
              >
                {formatQuotaMetric({
                  usedPercent: fiveHourPct,
                  estimatedQuotaUsd: provider.fiveHour.estimatedQuotaUsd,
                  creditsBalanceUsd: provider.credits.balanceUsd,
                  usingCredits: provider.credits.usingCredits,
                  displayMode: mode,
                  privacyShield,
                })}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.07]">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  fiveHourPct === null ? 'bg-zinc-700' : colors.bar
                }`}
                style={{
                  width: `${fiveHourPct === null ? 0 : Math.min(100, Math.max(fiveHourPct > 0 ? 2 : 0, fiveHourPct))}%`,
                }}
              />
            </div>
            <div className="flex items-center justify-between font-mono text-[10.5px] text-zinc-500 tabular-nums">
              <span>{formatCountdown(provider.fiveHour.resetsAt, nowMs)}</span>
              {!isCompact && fiveHourPct !== null && <span>{fiveHourPct}% used</span>}
            </div>
          </div>
        )}

        {/* Secondary Weekly Cap (single-pool cards) */}
        {!isCompact && !hasSubQuotas && (
          <div className="space-y-1 pt-0.5">
            <div className="flex items-baseline justify-between gap-2 text-[11px]">
              <span className="text-zinc-500">Weekly cap</span>
              <span className="font-mono text-zinc-400 tabular-nums">
                {weeklyPct === null ? 'Waiting for sync' : `${weeklyPct}% used`}
              </span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  weeklyPct === null
                    ? 'bg-zinc-700'
                    : weeklyPct >= 100
                      ? 'bg-[#F87171]'
                      : weeklyPct >= 85
                        ? 'bg-[#FBBF24]'
                        : 'bg-zinc-400'
                }`}
                style={{
                  width: `${weeklyPct === null ? 0 : Math.min(100, Math.max(weeklyPct > 0 ? 2 : 0, weeklyPct))}%`,
                }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Official Claude Code Hook Setup / Waiting State */}
      {isClaudeAwaitingHook && (
        <div className="mt-4 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2.5">
          {provider.hookStatus?.installed ? (
            <div className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#34D399]" />
              <div className="min-w-0 text-[11px] leading-snug text-zinc-300">
                <p className="font-medium text-zinc-100">Official hook installed</p>
                <p className="mt-0.5 text-zinc-500">
                  Run your next Claude Code prompt — exact 5h &amp; weekly % sync automatically.
                </p>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="text-[11px] text-zinc-400">
                Connect Claude Code&apos;s official <code className="font-mono">statusLine</code> hook for exact auto-sync:
              </p>
              <button
                type="button"
                disabled={installingHook}
                onClick={onInstallClaudeHook}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-zinc-100 px-3 py-1.5 text-[11px] font-semibold text-zinc-950 transition-colors hover:bg-white disabled:opacity-60"
              >
                <Plug className="h-3.5 w-3.5" />
                <span>{installingHook ? 'Connecting…' : 'Enable Official Claude Live Sync'}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Generic missing path CTA */}
      {needsSetupPrompt && (
        <div className="mt-4 flex items-center justify-between gap-2 rounded-lg border border-dashed border-white/15 bg-white/[0.02] px-3 py-2">
          <span className="text-[11px] text-zinc-400">No local logs found</span>
          <button
            type="button"
            onClick={() => onSync(provider)}
            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-white/[0.08] px-2 py-1 text-[11px] font-medium text-zinc-100 transition-colors hover:bg-white/[0.14]"
          >
            <FolderOpen className="h-3 w-3" />
            <span>Set Path / Sync</span>
          </button>
        </div>
      )}

      {/* Footer: Sparkline, pace, API value & credits */}
      {!isCompact && (
        <div className="mt-auto pt-4">
          <div className="flex items-center justify-between gap-3 border-t border-white/8 pt-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                {provider.apiValue7dUsd > 0 && (
                  <span
                    className={`inline-flex items-center rounded-md border border-[#34D399]/20 bg-[#34D399]/[0.07] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#6EE7B7] tabular-nums ${
                      privacyShield ? 'privacy-blur' : 'privacy-clear'
                    }`}
                  >
                    {formatCurrency(provider.apiValue7dUsd, privacyShield)} API val / 7d
                  </span>
                )}
                {!provider.credits.usingCredits &&
                  provider.credits.balanceUsd !== null &&
                  provider.credits.balanceUsd > 0 && (
                    <span
                      className={`font-mono text-[10.5px] text-zinc-400 tabular-nums ${
                        privacyShield ? 'privacy-blur' : 'privacy-clear'
                      }`}
                    >
                      {formatCurrency(provider.credits.balanceUsd, privacyShield)} credits
                    </span>
                  )}
              </div>
              <p className="mt-1.5 truncate font-mono text-[10.5px] text-zinc-500">
                {provider.paceLabel ??
                  (provider.tokens7d.total > 0
                    ? `${formatTokens(provider.tokens7d.total)} tok · ${provider.sessionCount7d} sessions (7d)`
                    : `${provider.sessionCount7d} local sessions (7d)`)}
              </p>
            </div>
            <Sparkline data={provider.sparkline5h} color={sparkColor} />
          </div>
        </div>
      )}
    </article>
  );
}
