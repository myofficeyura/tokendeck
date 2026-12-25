import { Plug, SlidersHorizontal } from 'lucide-react';
import type { ProviderId, ProviderView, RoutingRecommendation } from '../../shared/types.js';
import {
  formatCountdown,
  formatCurrency,
  formatPromoEndsIn,
  statusColorClasses,
} from '../lib/format.js';

interface SimpleDashboardProps {
  providers: ProviderView[];
  routing: RoutingRecommendation[];
  privacyShield: boolean;
  isDemo: boolean;
  nowMs: number;
  installingHook?: boolean;
  onSync: (provider: ProviderView) => void;
  onQuickPercent: (providerId: ProviderId, usedPercent: number) => void;
  onInstallClaudeHook?: () => void;
}

export function SimpleDashboard({
  providers,
  routing,
  privacyShield,
  isDemo,
  nowMs,
  installingHook,
  onSync,
  onQuickPercent,
  onInstallClaudeHook,
}: SimpleDashboardProps) {
  return (
    <div className="mx-auto max-w-5xl space-y-6 pt-4">
      {/* Quiet 1-line "Use now" routing strip */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {routing.map((item) => {
          const colors = statusColorClasses(item.recommendedStatus);
          return (
            <div
              key={item.taskId}
              className="inline-flex items-center gap-2 rounded-full border border-white/8 bg-[#111114] px-3.5 py-1.5 text-xs"
            >
              <span className={`h-1.5 w-1.5 rounded-full ${colors.dot}`} aria-hidden="true" />
              <span className="text-zinc-500">{item.label}</span>
              <span className="font-medium text-zinc-100">{item.recommendedTool}</span>
            </div>
          );
        })}
      </div>

      {/* Ultra-clean 3-column numbers-only grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {providers.map((p) => {
          const colors = statusColorClasses(p.status);
          const hasSubs = Array.isArray(p.subQuotas) && p.subQuotas.length > 0;
          const usedPct = p.fiveHour.usedPercent;
          const leftPct = usedPct === null ? null : Math.max(0, 100 - usedPct);
          const isClaudeAwaitingHook = !isDemo && p.id === 'anthropic' && usedPct === null;

          return (
            <article
              key={p.id}
              className={`flex flex-col rounded-2xl border bg-[#111114] p-6 transition-colors ${colors.border}`}
            >
              {/* Header */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className={`h-2 w-2 rounded-full ${colors.dot}`} aria-hidden="true" />
                  <h2 className="text-base font-semibold tracking-tight text-zinc-50">
                    {p.name}
                  </h2>
                  {p.activePromo && (
                    <span
                      title={`${p.activePromo.label} (${formatPromoEndsIn(p.activePromo.endsAt, nowMs)}). Auto-reverts to 1x.`}
                      className="rounded border border-[#34D399]/30 bg-[#34D399]/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#6EE7B7]"
                    >
                      {p.activePromo.multiplier}x
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onSync(p)}
                  title={`Calibrate ${p.name}`}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200"
                >
                  <SlidersHorizontal className="h-3 w-3" />
                </button>
              </div>

              {/* Numbers & Slim Bar */}
              {hasSubs ? (
                <div className="mt-5 space-y-4">
                  {p.subQuotas!.map((sub) => {
                    const subColors = statusColorClasses(sub.status);
                    const subUsed = sub.usedPercent ?? 0;
                    const subLeft = sub.usedPercent === null ? null : Math.max(0, 100 - subUsed);
                    return (
                      <div key={sub.id} className="space-y-1.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-xs font-medium text-zinc-400">{sub.label}</span>
                          <span
                            className={`font-mono text-2xl font-semibold tracking-tight tabular-nums ${
                              sub.status === 'healthy' ? 'text-zinc-50' : subColors.text
                            }`}
                          >
                            {subLeft === null ? '—' : `${subLeft}%`}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${subColors.bar}`}
                            style={{ width: `${sub.usedPercent === null ? 0 : Math.max(subUsed > 0 ? 3 : 0, Math.min(100, subUsed))}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between font-mono text-[10.5px] text-zinc-500 tabular-nums">
                          <span>{sub.resetsAt ? formatCountdown(sub.resetsAt, nowMs) : 'Ready'}</span>
                          {typeof sub.weeklyUsedPercent === 'number' && (
                            <span>Wk {sub.weeklyUsedPercent}%</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : isClaudeAwaitingHook ? (
                <div className="mt-6 flex flex-1 flex-col justify-between gap-4">
                  <div>
                    <p className="font-mono text-2xl font-semibold text-zinc-300">
                      {p.hookStatus?.installed ? 'Waiting…' : 'Not linked'}
                    </p>
                    <p className="mt-1.5 text-xs text-zinc-500">
                      {p.hookStatus?.installed
                        ? 'Send one prompt in Claude Code to sync live %.'
                        : 'Link official Claude Code hook for exact auto-sync.'}
                    </p>
                  </div>
                  {!p.hookStatus?.installed && (
                    <button
                      type="button"
                      disabled={installingHook}
                      onClick={onInstallClaudeHook}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-zinc-100 py-2 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-60"
                    >
                      <Plug className="h-3.5 w-3.5" />
                      <span>{installingHook ? 'Linking…' : 'Enable Live Sync'}</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="mt-6 space-y-3">
                  <div className="flex items-baseline justify-between gap-3">
                    {p.credits.usingCredits ? (
                      <span
                        className={`font-mono text-3xl font-semibold tracking-tight text-[#F87171] tabular-nums ${
                          privacyShield ? 'privacy-blur' : 'privacy-clear'
                        }`}
                      >
                        {p.credits.balanceUsd !== null
                          ? formatCurrency(p.credits.balanceUsd, privacyShield)
                          : 'Credits'}
                      </span>
                    ) : (
                      <span
                        className={`font-mono text-4xl font-semibold tracking-tight tabular-nums ${
                          p.status === 'healthy' ? 'text-zinc-50' : colors.text
                        }`}
                      >
                        {leftPct === null ? '—' : `${leftPct}%`}
                      </span>
                    )}
                    <span className="font-mono text-xs text-zinc-500">
                      {p.credits.usingCredits ? 'credits left' : 'left'}
                    </span>
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${colors.bar}`}
                      style={{
                        width: `${usedPct === null ? 0 : Math.max(usedPct > 0 ? 3 : 0, Math.min(100, usedPct))}%`,
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-between font-mono text-xs text-zinc-500 tabular-nums">
                    <span>{p.fiveHour.resetsAt ? formatCountdown(p.fiveHour.resetsAt, nowMs) : 'Ready'}</span>
                    {p.weekly.usedPercent !== null && <span>Wk {p.weekly.usedPercent}%</span>}
                  </div>
                </div>
              )}

              {/* Subtle quick override for single-pool cards already synced */}
              {!hasSubs && !isClaudeAwaitingHook && usedPct !== null && (
                <div className="mt-5 flex items-center gap-1 border-t border-white/6 pt-3">
                  {[0, 50, 85, 100].map((pct) => {
                    const active = Math.abs(usedPct - pct) <= 4;
                    return (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => onQuickPercent(p.id, pct)}
                        className={`flex-1 rounded-md py-1 font-mono text-[10.5px] transition-colors ${
                          active
                            ? 'bg-white/[0.12] text-zinc-100'
                            : 'text-zinc-600 hover:bg-white/[0.05] hover:text-zinc-300'
                        }`}
                        title={`Override ${p.name} used % to ${pct}%`}
                      >
                        {pct}%
                      </button>
                    );
                  })}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
