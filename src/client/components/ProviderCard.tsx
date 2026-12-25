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
      className={`group flex h-full min-w-0 cursor-pointer flex-col justify-between rounded-2xl border bg-[#111114] p-3.5 transition-colors duration-150 hover:border-white/18 hover:bg-[#141418] focus:outline-none focus:ring-1 focus:ring-zinc-600 lg:p-5 ${colors.border}`}
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5 lg:gap-2">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              provider.status === 'unknown' && showGreenSync ? 'bg-[#34D399]' : colors.dot
            }`}
            aria-hidden="true"
          />
          <h2 className="truncate text-[14px] font-semibold tracking-tight text-zinc-50 lg:text-[16px]">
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
            className={`whitespace-nowrap font-mono text-[9.5px] lg:text-[10px] ${
              showGreenSync ? 'text-[#6EE7B7]' : 'text-zinc-500'
            }`}
          >
            {provider.syncLabel}
          </span>
          <ChevronRight className="h-3.5 w-3.5 text-zinc-600 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-zinc-300" />
        </div>
      </div>

      {/* Middle Body: Symmetrical recessed panels */}
      <div className="mt-3 flex flex-1 flex-col justify-center lg:mt-3.5">
        {hasSubQuotas ? (
          /* Antigravity (Center): 4 Bars across 2 symmetrical panels */
          <div className="flex flex-col gap-2 lg:gap-2.5">
            {provider.subQuotas!.map((sub) => (
              <div
                key={sub.id}
                className="space-y-2 rounded-xl border border-white/[0.06] bg-[#0B0B0E]/80 p-2.5 lg:space-y-2.5 lg:p-3"
              >
                <p className="text-[11px] font-semibold tracking-tight text-zinc-200 lg:text-[11.5px]">
                  {sub.label}
                </p>
                <QuotaBar
                  label="5-hour"
                  usedPercent={sub.usedPercent}
                  resetsAt={sub.resetsAt}
                  windowMinutes={300}
                  nowMs={nowMs}
                  privacyShield={privacyShield}
                />
                <QuotaBar
                  label="Weekly"
                  usedPercent={typeof sub.weeklyUsedPercent === 'number' ? sub.weeklyUsedPercent : null}
                  resetsAt={sub.weeklyResetsAt ?? null}
                  windowMinutes={10080}
                  nowMs={nowMs}
                  privacyShield={privacyShield}
                />
              </div>
            ))}
          </div>
        ) : isClaudeAwaitingHook ? (
          <div className="flex flex-col items-start justify-center gap-3 rounded-xl border border-white/[0.06] bg-[#0B0B0E]/80 p-4">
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
          /* Claude Code (Left) & Codex (Right): 2 matched recessed panels */
          <div className="flex flex-1 flex-col justify-center gap-2 lg:gap-3">
            <div className="flex flex-1 flex-col justify-center rounded-xl border border-white/[0.06] bg-[#0B0B0E]/80 p-2.5 lg:p-3.5">
              <p className="mb-1.5 text-[11px] font-semibold tracking-tight text-zinc-200 lg:mb-2 lg:text-[11.5px]">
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
            <div className="flex flex-1 flex-col justify-center rounded-xl border border-white/[0.06] bg-[#0B0B0E]/80 p-2.5 lg:p-3.5">
              <p className="mb-1.5 text-[11px] font-semibold tracking-tight text-zinc-200 lg:mb-2 lg:text-[11.5px]">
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
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/6 pt-2 lg:mt-3.5 lg:pt-2.5">
        <span className="truncate text-[10px] text-zinc-600 lg:text-[10.5px]">{provider.poolTag}</span>
        <span className="shrink-0 whitespace-nowrap font-mono text-[10px] text-zinc-400 tabular-nums lg:text-[11px]">
          {lifetimeBadge}
        </span>
      </div>
    </div>
  );
});
