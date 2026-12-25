import { ArrowRightLeft, SlidersHorizontal } from 'lucide-react';
import type { RoutingRecommendation } from '../../shared/types.js';
import { formatCountdown, statusColorClasses } from '../lib/format.js';

interface RoutingBarProps {
  routing: RoutingRecommendation[];
  nowMs: number;
  onEditRules: () => void;
}

export function RoutingBar({ routing, nowMs, onEditRules }: RoutingBarProps) {
  return (
    <section className="rounded-xl border border-white/8 bg-[#111114] p-4" aria-label="Smart tool routing">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-[#34D399]" aria-hidden="true" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            Best Tool Right Now
          </h2>
        </div>
        <button
          type="button"
          onClick={onEditRules}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
        >
          <SlidersHorizontal className="h-3 w-3" />
          <span>Edit rules</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {routing.map((item) => {
          const colors = statusColorClasses(item.recommendedStatus);
          return (
            <div
              key={item.taskId}
              className={`rounded-lg border px-3.5 py-2.5 transition-colors ${
                item.isFallback
                  ? 'border-[#FBBF24]/25 bg-[#FBBF24]/[0.04]'
                  : 'border-white/8 bg-[#18181B]/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[11px] font-medium text-zinc-400">
                  {item.label}
                </span>
                {item.isFallback ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded border border-[#FBBF24]/30 bg-[#FBBF24]/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#FDE68A]">
                    <ArrowRightLeft className="h-2.5 w-2.5" />
                    Fallback
                  </span>
                ) : (
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${colors.dot}`} />
                )}
              </div>

              <div className="mt-1.5 flex items-baseline justify-between gap-2">
                <span className="truncate text-sm font-semibold text-zinc-100">
                  {item.recommendedTool}
                </span>
                {item.recommendedRemainingPercent !== null && (
                  <span className={`shrink-0 font-mono text-[11px] tabular-nums ${colors.text}`}>
                    {item.recommendedRemainingPercent}%
                  </span>
                )}
              </div>

              <p className="mt-1 truncate font-mono text-[10.5px] text-zinc-500 tabular-nums">
                {item.isFallback
                  ? `${item.primaryTool} · ${formatCountdown(item.primaryResetsAt, nowMs)}`
                  : item.reason}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
