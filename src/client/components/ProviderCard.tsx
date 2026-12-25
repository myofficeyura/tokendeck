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
      className={`group cursor-pointer rounded-2xl border bg-[#111114] p-5 transition-all hover:bg-[#15151A] focus:outline-none focus:ring-1 focus:ring-zinc-600 ${colors.border}`}
    >
      {/* Header Row */}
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

      {/* Bars */}
      {hasSubQuotas ? (
        /* Antigravity: 4 Bars (Gemini 5h + Weekly, Claude/GPT 5h + Weekly) */
        <div className="mt-4 space-y-4">
          {provider.subQuotas!.map((sub, idx) => (
            <div
              key={sub.id}
              className={`space-y-3 ${idx > 0 ? 'border-t border-white/6 pt-3.5' : ''}`}
            >
              <p className="text-xs font-semibold text-zinc-200">{sub.label}</p>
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
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-mono text-base font-semibold text-zinc-200">
              {provider.hookStatus?.installed ? 'Auto-sync active' : 'Live sync not connected'}
            </p>
            <p className="mt-0.5 text-xs text-zinc-500">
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
        /* Claude Code & Codex: 2 Bars (5-hour + Weekly) */
        <div className="mt-4 space-y-3.5">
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
          <QuotaBar
            label="Weekly"
            usedPercent={provider.weekly.usedPercent}
            resetsAt={provider.weekly.resetsAt}
            windowMinutes={provider.weekly.windowMinutes || 10080}
            nowMs={nowMs}
            privacyShield={privacyShield}
          />
        </div>
      )}

      {/* Footer: Lifetime Tokens & Sessions */}
      <div className="mt-4 flex justify-end border-t border-white/6 pt-2.5">
        <span className="font-mono text-[11px] text-zinc-500 tabular-nums">{lifetimeBadge}</span>
      </div>
    </div>
  );
}
