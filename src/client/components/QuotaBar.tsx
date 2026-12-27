import { memo, useEffect, useState } from 'react';
import { computeBarPacing } from '../../shared/pacing.js';
import { formatCountdown, formatCurrency, formatEtaMinutes } from '../lib/format.js';
import { BarMeter, GaugeMeter, type MeterStyle } from './Meters.tsx';

interface QuotaBarProps {
  meterStyle: MeterStyle;
  label: string;
  usedPercent: number | null;
  resetsAt: string | null;
  windowMinutes: number;
  speed: number | null;
  nowMs: number;
  usingCredits?: boolean;
  creditsBalanceUsd?: number | null;
  privacyShield: boolean;
  compact?: boolean;
}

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
    setTickMs(Date.now());
    if (!resetsAt) return;
    const remaining = Date.parse(resetsAt) - Date.now();
    if (remaining <= 0 || remaining > ONE_HOUR_MS) return;

    const timer = setInterval(() => setTickMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [resetsAt, parentNowMs]);

  if (resetsAt) {
    const [verb, time] = formatCountdown(resetsAt, tickMs).split(' in ');
    return (
      <span className={className} title={title}>
        {verb}
        {time && <span className="max-[399px]:hidden"> in</span>} {time}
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

  if (usedPercent === null) {
    return (
      <span className={className} title="The last reading is from before this window. A new one appears on the next sync.">
        Waiting for live data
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
  meterStyle,
  label,
  usedPercent,
  resetsAt,
  windowMinutes,
  speed,
  nowMs,
  usingCredits = false,
  creditsBalanceUsd = null,
  privacyShield,
  compact = false,
}: QuotaBarProps) {
  const pacing = computeBarPacing({
    usedPercent,
    resetsAt,
    windowMinutes,
    usingCredits,
    speed,
    nowMs,
  });

  const clampedUsed = usedPercent === null ? null : Math.min(100, Math.max(0, usedPercent));
  const meter = {
    usedPercent: clampedUsed,
    // An unused window has not started: its clock is parked at 0
    timePercent: pacing.elapsedPercent ?? (clampedUsed === 0 ? 0 : null),
    speed,
    paceColor: pacing.paceColor,
  };
  const meterTitle =
    usedPercent === null
      ? 'Waiting for data'
      : [
          `Used: ${usedPercent}%`,
          pacing.elapsedPercent !== null && `Time passed: ${Math.round(pacing.elapsedPercent)}% (white mark)`,
          speed !== null &&
            `Speed: ${speed.toFixed(1)}× over the last ${windowMinutes > 1440 ? '24 hours' : '10 minutes'}. 1× uses up the limit right at the reset`,
        ]
          .filter(Boolean)
          .join('\n');

  const labelText = (
    <span className="shrink-0 whitespace-nowrap text-[12px] font-medium text-zinc-300 sm:text-[13px] lg:text-[14px] xl:text-[15px] [@media(max-height:520px)]:text-[11px]">
      {label}
    </span>
  );

  const creditsText = usingCredits && (
    <span
      className={`whitespace-nowrap font-mono text-[10.5px] font-semibold text-[#F87171] tabular-nums sm:text-[12px] lg:text-[13px] [@media(max-height:520px)]:text-[10px] ${
        privacyShield ? 'privacy-blur' : 'privacy-clear'
      }`}
    >
      {creditsBalanceUsd === null ? 'Credits' : `${formatCurrency(creditsBalanceUsd, privacyShield)} credits`}
    </span>
  );

  const speedText = clampedUsed !== null && (
    <span
      className={`whitespace-nowrap font-mono text-[10.5px] text-zinc-400 tabular-nums lg:text-[11.5px] xl:text-[12.5px] [@media(max-height:520px)]:text-[10px] ${
        compact ? 'hidden sm:inline' : ''
      }`}
    >
      {speed === null ? `${100 - clampedUsed}% left` : `${speed.toFixed(1)}× speed`}
    </span>
  );

  // On a phone's narrow dials the needle already says this
  const hideOnPhones = compact || meterStyle === 'gauge' ? 'hidden sm:inline' : '';
  const paceText =
    pacing.etaMinutesToFull !== null ? (
      <span
        className={`truncate whitespace-nowrap font-mono text-[10px] font-medium xl:text-[11px] [@media(max-height:520px)]:text-[9.5px] ${
          pacing.paceColor === 'danger' ? 'text-[#F87171]' : 'text-[#FBBF24]'
        } ${hideOnPhones}`}
      >
        {formatEtaMinutes(pacing.etaMinutesToFull)} to 100%
      </span>
    ) : pacing.underpaceWarning ? (
      <span
        className={`truncate whitespace-nowrap font-mono text-[10px] font-medium text-[#F87171]/90 xl:text-[11px] [@media(max-height:520px)]:text-[9.5px] ${hideOnPhones}`}
      >
        <span className="hidden xl:inline">Won&apos;t finish in time</span>
        <span className="xl:hidden">Behind pace</span>
      </span>
    ) : null;

  const countdown = (
    <LiveCountdown
      resetsAt={resetsAt}
      usedPercent={usedPercent}
      parentNowMs={nowMs}
      className={`whitespace-nowrap font-mono text-[10.5px] tabular-nums sm:text-[11px] lg:text-[11.5px] xl:text-[12px] [@media(max-height:520px)]:text-[10px] ${
        pacing.underpaceWarning ? 'font-medium text-[#F87171]' : 'text-zinc-400'
      }`}
      title={
        pacing.underpaceWarning && pacing.projectedFinalPercent !== null
          ? `At current average pace (~${pacing.projectedFinalPercent}% used by reset), unused quota will expire — speed up.`
          : undefined
      }
    />
  );

  if (meterStyle === 'gauge') {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1" title={meterTitle}>
        <GaugeMeter {...meter} className="min-h-0 w-full shrink grow basis-32 sm:basis-44" />
        <div className="flex shrink-0 flex-wrap items-baseline justify-center gap-x-2 text-center">
          {labelText}
          {creditsText || speedText}
          <span className={`flex flex-wrap justify-center gap-x-2 ${compact ? 'sm:basis-full' : 'basis-full'}`}>
            {countdown}
            {paceText}
          </span>
        </div>
      </div>
    );
  }

  // On wide screens the details move up beside the label, so the bar gets their row
  return (
    <div
      className="grid min-h-0 flex-1 grid-cols-[auto_minmax(0,1fr)_auto] grid-rows-[auto_minmax(0.625rem,3.5rem)_auto] content-center items-baseline gap-x-2 gap-y-1 sm:grid-rows-[auto_minmax(0.625rem,3.5rem)] sm:gap-y-1.5 lg:gap-x-3 xl:gap-y-2.5 [@media(max-height:520px)]:gap-y-1"
      title={meterTitle}
    >
      {labelText}
      <div className="col-span-3 row-start-3 flex min-w-0 items-baseline justify-between gap-x-3 sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:justify-start">
        {countdown}
        {paceText}
      </div>
      <div className="col-start-3 row-start-1 flex items-baseline gap-1.5 whitespace-nowrap lg:gap-2">
        {creditsText || speedText}
        <span
          className={`font-mono text-[17px] leading-none font-semibold tabular-nums sm:text-[19px] lg:text-[24px] xl:text-[28px] [@media(max-height:520px)]:text-[14px] ${
            clampedUsed === null ? 'text-zinc-500' : 'text-zinc-50'
          }`}
        >
          {clampedUsed === null ? '—' : `${clampedUsed}%`}
        </span>
        {clampedUsed !== null && (
          <span className="font-mono text-[10.5px] text-zinc-200 lg:text-[11.5px] xl:text-[12.5px] [@media(max-height:520px)]:text-[10px]">
            used
          </span>
        )}
      </div>
      <BarMeter {...meter} className="col-span-3 row-start-2 self-stretch" />
    </div>
  );
});
