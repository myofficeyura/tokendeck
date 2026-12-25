import { Activity, CheckCircle2, DollarSign } from 'lucide-react';
import type { DashboardSummary } from '../../shared/types.js';
import { formatCurrency } from '../lib/format.js';

interface SummaryStripProps {
  summary: DashboardSummary;
  privacyShield: boolean;
}

export function SummaryStrip({ summary, privacyShield }: SummaryStripProps) {
  return (
    <section className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Summary metrics">
      {/* Most Used */}
      <div className="rounded-xl border border-white/8 bg-[#111114] px-4 py-3.5">
        <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-zinc-500">
          <span>Most Used</span>
          <Activity className="h-3.5 w-3.5 text-zinc-500" />
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-2">
          <span className="truncate text-[17px] font-semibold text-zinc-100">
            {summary.mostUsed?.name ?? '—'}
          </span>
          <span
            className={`shrink-0 font-mono text-xs tabular-nums ${
              summary.creditsBurningCount > 0 ? 'text-[#F87171]' : 'text-zinc-300'
            }`}
          >
            {summary.mostUsed?.metricLabel ?? 'No data'}
          </span>
        </div>
      </div>

      {/* Ready / Unused */}
      <div className="rounded-xl border border-white/8 bg-[#111114] px-4 py-3.5">
        <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-zinc-500">
          <span>Ready / Unused</span>
          <CheckCircle2 className="h-3.5 w-3.5 text-[#34D399]" />
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-2">
          <span className="truncate text-[17px] font-semibold text-zinc-100">
            {summary.readyUnused?.name ?? 'Sync a pool'}
          </span>
          <span className="shrink-0 font-mono text-xs text-[#34D399] tabular-nums">
            {summary.readyUnused?.metricLabel ?? '—'}
          </span>
        </div>
      </div>

      {/* Total API Value Saved */}
      <div className="rounded-xl border border-white/8 bg-[#111114] px-4 py-3.5">
        <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-zinc-500">
          <span>API Value Saved (7d)</span>
          <DollarSign className="h-3.5 w-3.5 text-[#34D399]" />
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-2">
          <span
            className={`font-mono text-[17px] font-semibold text-zinc-100 tabular-nums ${
              privacyShield ? 'privacy-blur' : 'privacy-clear'
            }`}
          >
            {formatCurrency(summary.totalApiValue7dUsd, privacyShield)}
          </span>
          <span
            className={`shrink-0 font-mono text-[11px] text-zinc-400 tabular-nums ${
              privacyShield ? 'privacy-blur' : 'privacy-clear'
            }`}
          >
            ~{formatCurrency(summary.totalNetSavingsMonthlyUsd, privacyShield)}/mo net
          </span>
        </div>
      </div>
    </section>
  );
}
