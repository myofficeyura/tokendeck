import { memo, useEffect, useState } from 'react';
import { computeBarPacing, type PaceColor } from '../../shared/pacing.js';
import { formatCountdown, formatCurrency, formatEtaMinutes } from '../lib/format.js';

interface QuotaBarProps {
  label: string;
  usedPercent: number | null;
  resetsAt: string | null;
  windowMinutes: number;
  nowMs: number;
  usingCredits?: boolean;
  creditsBalanceUsd?: number | null;
  privacyShield?: boolean;
  compact?: boolean;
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

  if (resetsAt) {
    return (
      <span className={className} title={title}>
        {formatCountdown(resetsAt, tickMs)}
      </span>
    );
  }

  if (usedPercent !== null && usedPercent > 0) {
    return (
      <span
        className={className}
        title="No reset timestamp recorded yet. Run one prompt or paste the reset time in Sync & Credits."
      >
        <span className="hidden lg:inline">Run a prompt to sync reset</span>
        <span className="lg:hidden">Sync reset time</span>
      </span>
    );
  }

  return (
    <span
      className={className}
      title="This rolling window has not started yet. Its reset countdown begins on your first prompt."
    >
      Starts on first use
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
  compact = false,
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
    <div className="space-y-1 sm:space-y-1.5 xl:space-y-2 [@media(max-height:520px)]:space-y-0.5">
      <div className="flex items-baseline justify-between gap-1.5">
        <span className="shrink-0 whitespace-nowrap text-[11.5px] font-medium text-zinc-400 sm:text-[12px] lg:text-[13px] xl:text-[14px] [@media(max-height:520px)]:text-[11px]">
          {label}
        </span>

        {usingCredits ? (
          <span
            className={`whitespace-nowrap font-mono text-[11.5px] font-semibold text-[#F87171] tabular-nums sm:text-[12px] lg:text-[13px] xl:text-[14px] [@media(max-height:520px)]:text-[11px] ${
              privacyShield ? 'privacy-blur' : 'privacy-clear'
            }`}
          >
            Credits
            {creditsBalanceUsd !== null ? ` · ${formatCurrency(creditsBalanceUsd, privacyShield)}` : ''}
          </span>
        ) : usedPercent === null ? (
          <span className="font-mono text-[11.5px] text-zinc-500 xl:text-[13.5px]">—</span>
        ) : (
          <div className="flex shrink-0 items-baseline gap-1 whitespace-nowrap font-mono tabular-nums lg:gap-1.5">
            <span
              className={`text-[11.5px] font-semibold sm:text-[12px] lg:text-[13px] xl:text-[14px] [@media(max-height:520px)]:text-[11px] ${colors.text}`}
            >
              {clampedUsed}%
              <span className={compact ? 'hidden sm:inline' : ''}> used</span>
            </span>
            <span
              className={`text-[10.5px] text-zinc-500 lg:text-[11.5px] xl:text-[12.5px] [@media(max-height:520px)]:text-[10px] ${
                compact ? 'hidden sm:inline' : ''
              }`}
            >
              · {leftPct}% left
            </span>
          </div>
        )}
      </div>

      <div
        className="relative h-[7px] w-full rounded-full bg-white/[0.08] sm:h-[8px] xl:h-[9px] [@media(max-height:520px)]:h-[6px]"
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

        {pacing.elapsedPercent !== null ? (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute -top-[2.5px] -bottom-[2.5px] w-[2.5px] -translate-x-1/2 rounded-full transition-[left] duration-300 xl:-top-[3px] xl:-bottom-[3px] xl:w-[3px] ${colors.marker}`}
            style={{ left: `${Math.min(99, Math.max(1, pacing.elapsedPercent))}%` }}
          />
        ) : usedPercent === 0 ? (
          <div
            aria-hidden="true"
            title="Window parked at 0:00 — timer starts on first use"
            className="pointer-events-none absolute -top-[2.5px] -bottom-[2.5px] left-[1%] w-[2.5px] -translate-x-1/2 rounded-full bg-zinc-400 ring-1 ring-[#09090B] xl:-top-[3px] xl:-bottom-[3px] xl:w-[3px]"
          />
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-1.5 font-mono text-[10.5px] tabular-nums sm:text-[11px] lg:text-[11.5px] xl:text-[12px] [@media(max-height:520px)]:text-[10px]">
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

        {pacing.etaMinutesToFull !== null ? (
          <span
            className={`truncate whitespace-nowrap text-[10px] font-medium xl:text-[11px] [@media(max-height:520px)]:text-[9.5px] ${
              pacing.paceColor === 'danger' ? 'text-[#F87171]' : 'text-[#FBBF24]'
            } ${compact ? 'hidden sm:inline' : ''}`}
          >
            {formatEtaMinutes(pacing.etaMinutesToFull)}
          </span>
        ) : pacing.underpaceWarning ? (
          <span
            className={`truncate whitespace-nowrap text-[10px] font-medium text-[#F87171]/90 xl:text-[11px] [@media(max-height:520px)]:text-[9.5px] ${
              compact ? 'hidden sm:inline' : ''
            }`}
          >
            <span className="hidden lg:inline">Won&apos;t finish in time</span>
            <span className="lg:hidden">Behind pace</span>
          </span>
        ) : null}
      </div>
    </div>
  );
});
