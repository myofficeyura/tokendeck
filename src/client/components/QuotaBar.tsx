import { memo, useEffect, useState } from 'react';
import { computeBarPacing, type PaceColor } from '../../shared/pacing.js';
import { formatCountdown, formatCurrency } from '../lib/format.js';

interface QuotaBarProps {
  label: string;
  usedPercent: number | null;
  resetsAt: string | null;
  windowMinutes: number;
  nowMs: number;
  usingCredits?: boolean;
  creditsBalanceUsd?: number | null;
  privacyShield?: boolean;
}

const COLOR_MAP: Record<
  PaceColor,
  { fill: string; marker: string; text: string }
> = {
  healthy: {
    fill: 'bg-[#34D399]',
    marker: 'bg-[#34D399] ring-1 ring-[#09090B]',
    text: 'text-[#6EE7B7]',
  },
  warning: {
    fill: 'bg-[#FBBF24]',
    marker: 'bg-[#FBBF24] ring-1 ring-[#09090B]',
    text: 'text-[#FDE68A]',
  },
  danger: {
    fill: 'bg-[#F87171]',
    marker: 'bg-[#F87171] ring-1 ring-[#09090B]',
    text: 'text-[#FCA5A5]',
  },
  neutral: {
    fill: 'bg-zinc-700',
    marker: 'bg-zinc-400 ring-1 ring-[#09090B]',
    text: 'text-zinc-400',
  },
};

const ONE_HOUR_MS = 60 * 60_000;

function LiveCountdown({
  resetsAt,
  usedPercent,
  parentNowMs,
  className,
  title,
}: {
  resetsAt: string | null;
  usedPercent: number | null;
  parentNowMs: number;
  className: string;
  title?: string;
}) {
  const [tickMs, setTickMs] = useState(parentNowMs);

  useEffect(() => {
    setTickMs(parentNowMs);
    if (!resetsAt) return;
    const targetMs = Date.parse(resetsAt);
    if (!Number.isFinite(targetMs)) return;
    const remaining = targetMs - Date.now();
    if (remaining <= 0 || remaining > ONE_HOUR_MS) return;

    const timer = setInterval(() => {
      setTickMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [resetsAt, parentNowMs]);

  const fallback =
    usedPercent !== null && usedPercent > 0 ? 'Active window' : 'Full capacity';

  return (
    <span className={className} title={title}>
      {resetsAt ? formatCountdown(resetsAt, tickMs) : fallback}
    </span>
  );
}

export const QuotaBar = memo(function QuotaBar({
  label,
  usedPercent,
  resetsAt,
  windowMinutes,
  nowMs,
  usingCredits = false,
  creditsBalanceUsd = null,
  privacyShield = false,
}: QuotaBarProps) {
  const pacing = computeBarPacing({
    usedPercent,
    resetsAt,
    windowMinutes,
    usingCredits,
    nowMs,
  });

  const colors = COLOR_MAP[pacing.paceColor];
  const clampedUsed = usedPercent === null ? 0 : Math.min(100, Math.max(0, usedPercent));
  const leftPct = usedPercent === null ? null : Math.max(0, 100 - clampedUsed);

  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-1.5">
        <span className="shrink-0 whitespace-nowrap text-[10.5px] font-medium text-zinc-400 lg:text-[11px]">
          {label}
        </span>

        {usingCredits ? (
          <span
            className={`whitespace-nowrap font-mono text-[10.5px] font-semibold text-[#F87171] tabular-nums lg:text-[11.5px] ${
              privacyShield ? 'privacy-blur' : 'privacy-clear'
            }`}
          >
            Credits
            {creditsBalanceUsd !== null ? ` · ${formatCurrency(creditsBalanceUsd, privacyShield)}` : ''}
          </span>
        ) : usedPercent === null ? (
          <span className="font-mono text-[11px] text-zinc-500">—</span>
        ) : (
          <div className="flex shrink-0 items-baseline gap-1 whitespace-nowrap font-mono tabular-nums lg:gap-1.5">
            <span className={`text-[10.5px] font-semibold lg:text-[11.5px] ${colors.text}`}>
              {clampedUsed}% used
            </span>
            <span className="text-[9.5px] text-zinc-500 lg:text-[10.5px]">· {leftPct}% left</span>
          </div>
        )}
      </div>

      <div
        className="relative h-[7px] w-full rounded-full bg-white/[0.08]"
        title={
          pacing.elapsedPercent !== null
            ? `Time elapsed: ${Math.round(pacing.elapsedPercent)}% · Used: ${usedPercent ?? 0}%`
            : usedPercent !== null
              ? `Used: ${usedPercent}%`
              : 'Waiting for data'
        }
      >
        <div
          className={`h-full rounded-full transition-[width] duration-300 ${colors.fill}`}
          style={{ width: `${usedPercent === null ? 0 : Math.max(clampedUsed > 0 ? 2 : 0, clampedUsed)}%` }}
        />

        {pacing.elapsedPercent !== null && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute -top-[3px] -bottom-[3px] w-[2.5px] -translate-x-1/2 rounded-full transition-[left] duration-300 ${colors.marker}`}
            style={{ left: `${Math.min(99, Math.max(1, pacing.elapsedPercent))}%` }}
          />
        )}
      </div>

      <div className="flex items-center justify-between gap-1.5 font-mono text-[9.5px] tabular-nums lg:text-[10.5px]">
        <LiveCountdown
          resetsAt={resetsAt}
          usedPercent={usedPercent}
          parentNowMs={nowMs}
          className={`whitespace-nowrap ${pacing.underpaceWarning ? 'font-medium text-[#F87171]' : 'text-zinc-500'}`}
          title={
            pacing.underpaceWarning && pacing.projectedFinalPercent !== null
              ? `At current average pace (~${pacing.projectedFinalPercent}% used by reset), unused quota will expire — speed up.`
              : undefined
          }
        />

        {pacing.underpaceWarning && (
          <span className="truncate whitespace-nowrap text-[9.5px] font-medium text-[#F87171]/90 lg:text-[10px]">
            <span className="hidden lg:inline">Won&apos;t finish in time</span>
            <span className="lg:hidden">Behind pace</span>
          </span>
        )}
      </div>
    </div>
  );
});
