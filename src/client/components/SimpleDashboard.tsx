import { SlidersHorizontal } from 'lucide-react';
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
  nowMs: number;
  onSync: (provider: ProviderView) => void;
  onQuickPercent: (providerId: ProviderId, usedPercent: number) => void;
}

const QUICK_STEPS = [0, 50, 85, 100];

export function SimpleDashboard({
  providers,
  routing,
  privacyShield,
  nowMs,
  onSync,
  onQuickPercent,
}: SimpleDashboardProps) {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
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

      {/* Ultra-clean 2x2 numbers-only grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {providers.map((p) => {
          const colors = statusColorClasses(p.status);
          const hasSubs = Array.isArray(p.subQuotas) && p.subQuotas.length > 0;
          const usedPct = p.fiveHour.usedPercent ?? 0;
          const leftPct = Math.max(0, 100 - usedPct);

          return (
            <article
              key={p.id}
              className={`flex flex-col rounded-2xl border bg-[#111114] p-6 transition-colors ${colors.border}`}
            >
              {/* Header */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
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
                  title={`Calibrate or paste usage for ${p.name}`}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200"
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  <span>Sync</span>
                </button>
              </div>

              {/* Numbers & Slim Bar */}
              {hasSubs ? (
                <div className="mt-5 space-y-4">
                  {p.subQuotas!.map((sub) => {
                    const subColors = statusColorClasses(sub.status);
                    const subUsed = sub.usedPercent ?? 0;
                    const subLeft = Math.max(0, 100 - subUsed);
                    return (
                      <div key={sub.id} className="space-y-2">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-xs font-medium text-zinc-400">{sub.label}</span>
                          <span
                            className={`font-mono text-2xl font-semibold tracking-tight tabular-nums ${
                              sub.status === 'healthy' ? 'text-zinc-50' : subColors.text
                            }`}
                          >
                            {subLeft}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${subColors.bar}`}
                            style={{ width: `${Math.max(subUsed > 0 ? 3 : 0, Math.min(100, subUsed))}%` }}
                          />
                        </div>
                        <p className="font-mono text-[11px] text-zinc-500 tabular-nums">
                          {sub.resetsAt ? formatCountdown(sub.resetsAt, nowMs) : 'Ready'}
                        </p>
                      </div>
                    );
                  })}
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
                        {leftPct}%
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
                        width: `${Math.max(usedPct > 0 ? 3 : 0, Math.min(100, usedPct))}%`,
                      }}
                    />
                  </div>

                  <p className="font-mono text-xs text-zinc-500 tabular-nums">
                    {p.fiveHour.resetsAt ? formatCountdown(p.fiveHour.resetsAt, nowMs) : 'Ready'}
                  </p>
                </div>
              )}

              {/* Quiet 1-tap calibrate row */}
              {!hasSubs && (
                <div className="mt-5 flex items-center gap-1 border-t border-white/6 pt-3">
                  {QUICK_STEPS.map((pct) => {
                    const active = Math.abs(usedPct - pct) <= 4 && p.fiveHour.usedPercent !== null;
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
                        title={`Set ${p.name} used % to ${pct}%`}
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
