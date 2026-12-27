import { memo } from 'react';
import { ChevronRight, Plug } from 'lucide-react';
import type { DashboardResponse, ProviderId, ProviderView } from '../../shared/types.js';
import {
  formatShortEndDate,
  formatTokens,
  getSyncStatus,
  STATUS_COLORS,
} from '../lib/format.js';
import type { MeterStyle } from './Meters.tsx';
import { QuotaBar } from './QuotaBar.tsx';

interface ProviderCardProps {
  provider: ProviderView;
  meterStyle: MeterStyle;
  showTokens: boolean;
  mode: DashboardResponse['mode'];
  privacyShield: boolean;
  nowMs: number;
  installingHook: boolean;
  onOpen: (id: ProviderId) => void;
  onInstallClaudeHook: () => void;
}

export const ProviderCard = memo(function ProviderCard({
  provider,
  meterStyle,
  showTokens,
  mode,
  privacyShield,
  nowMs,
  installingHook,
  onOpen,
  onInstallClaudeHook,
}: ProviderCardProps) {
  const colors = STATUS_COLORS[provider.status];
  const isGauge = meterStyle === 'gauge';
  // The credits balance takes a second line on phones; both dials use it so they stay the same size
  const compactDials = isGauge && !provider.credits.usingCredits;
  const isClaudeUnread = mode === 'live' && provider.id === 'anthropic' && provider.limitsUpdatedAt === null;
  const { label: syncLabel, isLive: showGreenSync } = getSyncStatus(provider, nowMs);

  const fullBadge = `${formatTokens(provider.tokensLifetime.total)} tok · ${provider.sessionCountLifetime} sess`;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(provider.id)}
      onKeyDown={(e) => {
        // Enter on the Enable Live Sync button inside the card belongs to that button
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(provider.id);
        }
      }}
      className={`desk-card group flex h-full min-h-0 min-w-0 cursor-pointer flex-col justify-between overflow-hidden rounded-2xl border bg-[#111114] p-3 transition-colors duration-150 hover:border-white/18 hover:bg-[#141418] focus:outline-none focus:ring-1 focus:ring-zinc-600 sm:p-3.5 lg:p-5 xl:p-6 ${colors.border}`}
    >
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
              provider.status === 'unknown' && showGreenSync ? 'bg-[#34D399]' : colors.dot
            }`}
            aria-hidden="true"
          />
          <h2 className="truncate text-[15px] font-semibold tracking-tight text-zinc-50 sm:text-[15.5px] lg:text-[18px] xl:text-[20px] [@media(max-height:520px)]:text-[13.5px]">
            {provider.name}
          </h2>
          {provider.activePromo && (
            <span
              title={`${provider.activePromo.label} — reverts to 1x after ${formatShortEndDate(provider.activePromo.endsAt)}`}
              className="hidden shrink-0 rounded border border-[#34D399]/30 bg-[#34D399]/10 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-[#6EE7B7] sm:inline-block"
            >
              {provider.activePromo.multiplier}x · {formatShortEndDate(provider.activePromo.endsAt)}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1 lg:gap-1.5">
          <span
            className={`whitespace-nowrap font-mono text-[10px] lg:text-[11px] xl:text-[11.5px] ${
              showGreenSync ? 'text-[#6EE7B7]' : 'text-zinc-500'
            }`}
          >
            {syncLabel}
          </span>
          <ChevronRight className="h-3.5 w-3.5 text-zinc-600 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-zinc-300" />
        </div>
      </div>

      <div className="mt-2 flex min-h-0 flex-1 flex-col justify-center sm:mt-2.5 lg:mt-4 [@media(max-height:520px)]:mt-1.5">
        {provider.subQuotas ? (
          <div className="grid h-full min-h-0 grid-cols-2 gap-2 sm:grid-cols-1 sm:gap-2.5 lg:gap-3.5 [@media(max-height:520px)]:gap-1.5">
            {provider.subQuotas.map((sub) => (
              <div
                key={sub.id}
                className="desk-panel flex min-h-0 flex-1 flex-col justify-center gap-2 rounded-xl border border-white/[0.06] bg-[#0B0B0E]/80 p-2.5 sm:p-3 lg:gap-3 lg:p-4 xl:p-5 [@media(max-height:520px)]:gap-1 [@media(max-height:520px)]:p-2"
              >
                <p className="truncate text-[11px] font-semibold tracking-tight text-zinc-200 sm:text-[12px] lg:text-[13px] xl:text-[14px] [@media(max-height:520px)]:text-[10.5px]">
                  {sub.label}
                </p>
                <div
                  className={`flex min-h-0 flex-1 flex-col ${
                    isGauge
                      ? 'gap-1.5 sm:flex-row sm:gap-3'
                      : 'gap-2 sm:gap-2.5 lg:gap-4 xl:gap-5 [@media(max-height:520px)]:gap-1'
                  }`}
                >
                  <QuotaBar
                    meterStyle={meterStyle}
                    label="5-hour"
                    usedPercent={sub.usedPercent}
                    resetsAt={sub.resetsAt}
                    windowMinutes={300}
                    speed={sub.speed}
                    nowMs={nowMs}
                    privacyShield={privacyShield}
                    compact
                  />
                  <QuotaBar
                    meterStyle={meterStyle}
                    label="Weekly"
                    usedPercent={sub.weeklyUsedPercent}
                    resetsAt={sub.weeklyResetsAt}
                    windowMinutes={10080}
                    speed={sub.weeklySpeed}
                    nowMs={nowMs}
                    privacyShield={privacyShield}
                    compact
                  />
                </div>
              </div>
            ))}
          </div>
        ) : isClaudeUnread ? (
          <div className="desk-panel flex h-full flex-col items-start justify-center gap-3 rounded-xl border border-white/[0.06] bg-[#0B0B0E]/80 p-4">
            <div>
              <p className="font-mono text-sm font-semibold text-zinc-200">
                Waiting for live limits
              </p>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                {provider.note}
              </p>
            </div>
            {!provider.hookStatus?.installed && (
              <button
                type="button"
                disabled={installingHook}
                onClick={(e) => {
                  e.stopPropagation();
                  onInstallClaudeHook();
                }}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-zinc-100 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white disabled:opacity-60"
              >
                <Plug className="h-3.5 w-3.5" />
                <span>{installingHook ? 'Connecting…' : 'Enable Live Sync'}</span>
              </button>
            )}
          </div>
        ) : (
          <div
            className={`desk-panel flex h-full min-h-0 flex-1 justify-center gap-2.5 rounded-xl border border-white/[0.06] bg-[#0B0B0E]/80 p-2.5 sm:gap-3 sm:p-3 lg:gap-4 lg:p-4 xl:gap-5 xl:p-5 [@media(max-height:520px)]:gap-1.5 [@media(max-height:520px)]:p-2 ${
              isGauge ? '' : 'flex-col'
            }`}
          >
            <QuotaBar
              meterStyle={meterStyle}
              label="5-hour"
              usedPercent={provider.fiveHour.usedPercent}
              resetsAt={provider.fiveHour.resetsAt}
              windowMinutes={provider.fiveHour.windowMinutes}
              speed={provider.fiveHour.speed}
              nowMs={nowMs}
              usingCredits={provider.credits.usingCredits}
              creditsBalanceUsd={provider.credits.balanceUsd}
              privacyShield={privacyShield}
              compact={compactDials}
            />
            <QuotaBar
              meterStyle={meterStyle}
              label="Weekly"
              usedPercent={provider.weekly.usedPercent}
              resetsAt={provider.weekly.resetsAt}
              windowMinutes={provider.weekly.windowMinutes}
              speed={provider.weekly.speed}
              nowMs={nowMs}
              privacyShield={privacyShield}
              compact={compactDials}
            />
          </div>
        )}
      </div>

      {showTokens && (
        // Tucked into the card's bottom padding where height is scarce, so the meters keep their size
        <div className="mt-1 -mb-1.5 flex shrink-0 items-center justify-between gap-2 border-white/6 leading-tight [@media(min-width:640px)_and_(min-height:701px)]:mt-3 [@media(min-width:640px)_and_(min-height:701px)]:mb-0 [@media(min-width:640px)_and_(min-height:701px)]:border-t [@media(min-width:640px)_and_(min-height:701px)]:pt-2">
          <span className="truncate text-[10px] text-zinc-500 sm:text-[10.5px] xl:text-[11.5px]">
            {provider.poolTag}
          </span>
          <span className="shrink-0 whitespace-nowrap font-mono text-[10.5px] text-zinc-400 tabular-nums lg:text-[11px] xl:text-[12px]">
            {fullBadge}
          </span>
        </div>
      )}
    </div>
  );
});
