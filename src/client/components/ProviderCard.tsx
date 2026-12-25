import { memo } from 'react';
import { ChevronRight, Plug } from 'lucide-react';
import type { ProviderView } from '../../shared/types.js';
import { formatShortEndDate, formatTokens, statusColorClasses } from '../lib/format.js';
import { QuotaBar } from './QuotaBar.tsx';

interface ProviderCardProps {
  provider: ProviderView;
  privacyShield: boolean;
  isDemo: boolean;
  nowMs: number;
  installingHook?: boolean;
  onOpen: (provider: ProviderView) => void;
  onInstallClaudeHook?: () => void;
}

export const ProviderCard = memo(function ProviderCard({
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
  const isClaudeAwaitingHook =
    !isDemo && provider.id === 'anthropic' && provider.fiveHour.usedPercent === null;
  const showGreenSync = provider.syncMode === 'auto_synced';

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
      className={`desk-card group flex h-full min-h-0 min-w-0 cursor-pointer flex-col justify-between overflow-hidden rounded-2xl border bg-[#111114] p-2.5 transition-colors duration-150 hover:border-white/18 hover:bg-[#141418] focus:outline-none focus:ring-1 focus:ring-zinc-600 sm:p-3.5 lg:p-5 xl:p-6 ${colors.border}`}
    >
      {/* Header Row */}
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5 lg:gap-2">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              provider.status === 'unknown' && showGreenSync ? 'bg-[#34D399]' : colors.dot
            }`}
            aria-hidden="true"
          />
          <h2 className="truncate text-[13.5px] font-semibold tracking-tight text-zinc-50 sm:text-[14.5px] lg:text-[17px] xl:text-[19px] [@media(max-height:520px)]:text-[12.5px]">
            {provider.name}
          </h2>
          {provider.activePromo && (
            <span
              title={`${provider.activePromo.label} — reverts to 1x after ${formatShortEndDate(provider.activePromo.endsAt)}`}
              className="hidden shrink-0 rounded border border-[#34D399]/30 bg-[#34D399]/10 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-[#6EE7B7] sm:inline-block md:hidden lg:inline-block"
            >
              {provider.activePromo.multiplier}x · {formatShortEndDate(provider.activePromo.endsAt)}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1 lg:gap-1.5">
          <span
            className={`whitespace-nowrap font-mono text-[9.5px] lg:text-[10.5px] xl:text-[11px] ${
              showGreenSync ? 'text-[#6EE7B7]' : 'text-zinc-500'
            }`}
          >
            {provider.syncLabel}
          </span>
          <ChevronRight className="h-3.5 w-3.5 text-zinc-600 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-zinc-300" />
        </div>
      </div>

      {/* Middle Body: Fills 100% of remaining card height cleanly */}
      <div className="mt-1.5 flex min-h-0 flex-1 flex-col justify-center sm:mt-3 lg:mt-4 [@media(max-height:520px)]:mt-1.5">
        {hasSubQuotas ? (
          /* Antigravity (Center): Side-by-side 2-col on Portrait Phone, stacked full-height on Landscape/Desktop */
          <div className="grid h-full min-h-0 grid-cols-2 gap-1.5 sm:grid-cols-1 sm:gap-2.5 lg:gap-3.5 [@media(max-height:520px)]:gap-1.5">
            {provider.subQuotas!.map((sub) => (
              <div
                key={sub.id}
                className="flex min-h-0 flex-1 flex-col justify-center gap-1.5 rounded-xl border border-white/[0.06] bg-[#0B0B0E]/80 p-2 sm:p-2.5 lg:gap-3.5 lg:p-4 xl:gap-5 xl:p-5 [@media(max-height:520px)]:gap-1 [@media(max-height:520px)]:p-1.5"
              >
                <p className="truncate text-[10.5px] font-semibold tracking-tight text-zinc-200 sm:text-[11.5px] xl:text-[13.5px] [@media(max-height:520px)]:text-[9.5px]">
                  {sub.label}
                </p>
                <QuotaBar
                  label="5-hour"
                  usedPercent={sub.usedPercent}
                  resetsAt={sub.resetsAt}
                  windowMinutes={300}
                  nowMs={nowMs}
                  privacyShield={privacyShield}
                  compact
                />
                <QuotaBar
                  label="Weekly"
                  usedPercent={typeof sub.weeklyUsedPercent === 'number' ? sub.weeklyUsedPercent : null}
                  resetsAt={sub.weeklyResetsAt ?? null}
                  windowMinutes={10080}
                  nowMs={nowMs}
                  privacyShield={privacyShield}
                  compact
                />
              </div>
            ))}
          </div>
        ) : isClaudeAwaitingHook ? (
          <div className="flex h-full flex-col items-start justify-center gap-3 rounded-xl border border-white/[0.06] bg-[#0B0B0E]/80 p-4">
            <div>
              <p className="font-mono text-sm font-semibold text-zinc-200">
                {provider.hookStatus?.installed ? 'Auto-sync active' : 'Live sync not connected'}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                {provider.hookStatus?.installed
                  ? 'Exact 5h & weekly bars update on your next Claude Code prompt.'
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
        ) : (
          /* Claude Code (Left) & Codex (Right): 2 full-height matched recessed panels */
          <div className="grid h-full min-h-0 grid-cols-1 gap-1.5 sm:gap-2.5 lg:gap-3.5 [@media(max-height:520px)]:gap-1.5">
            <div className="flex min-h-0 flex-1 flex-col justify-center rounded-xl border border-white/[0.06] bg-[#0B0B0E]/80 p-2 sm:p-3 lg:p-5 xl:p-6 [@media(max-height:520px)]:p-1.5">
              <p className="desk-subhead mb-2.5 text-[12px] font-semibold tracking-tight text-zinc-200 xl:mb-3.5 xl:text-[14px]">
                5-hour Window
              </p>
              <QuotaBar
                label="5-hour"
                usedPercent={provider.fiveHour.usedPercent}
                resetsAt={provider.fiveHour.resetsAt}
                windowMinutes={provider.fiveHour.windowMinutes || 300}
                nowMs={nowMs}
                usingCredits={provider.credits.usingCredits}
                creditsBalanceUsd={provider.credits.balanceUsd}
                privacyShield={privacyShield}
              />
            </div>
            <div className="flex min-h-0 flex-1 flex-col justify-center rounded-xl border border-white/[0.06] bg-[#0B0B0E]/80 p-2 sm:p-3 lg:p-5 xl:p-6 [@media(max-height:520px)]:p-1.5">
              <p className="desk-subhead mb-2.5 text-[12px] font-semibold tracking-tight text-zinc-200 xl:mb-3.5 xl:text-[14px]">
                Weekly Limit
              </p>
              <QuotaBar
                label="Weekly"
                usedPercent={provider.weekly.usedPercent}
                resetsAt={provider.weekly.resetsAt}
                windowMinutes={provider.weekly.windowMinutes || 10080}
                nowMs={nowMs}
                privacyShield={privacyShield}
              />
            </div>
          </div>
        )}
      </div>

      {/* Footer: Pool Tag + Lifetime Tokens & Sessions */}
      <div className="mt-1.5 flex shrink-0 items-center justify-between gap-2 border-t border-white/6 pt-1.5 sm:mt-3 sm:pt-2.5 lg:mt-4 [@media(max-height:520px)]:mt-1 [@media(max-height:520px)]:pt-1">
        <span className="truncate text-[9.5px] text-zinc-600 sm:text-[10.5px] xl:text-[11.5px]">
          {provider.poolTag}
        </span>
        <span className="shrink-0 whitespace-nowrap font-mono text-[9.5px] text-zinc-400 tabular-nums sm:text-[10.5px] xl:text-[12px]">
          {lifetimeBadge}
        </span>
      </div>
    </div>
  );
});
