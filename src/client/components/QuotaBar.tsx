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
    marker: 'bg-[#34D399] shadow-[0_0_0_1px_rgba(9,9,11,0.85)]',
    text: 'text-[#6EE7B7]',
  },
  warning: {
    fill: 'bg-[#FBBF24]',
    marker: 'bg-[#FBBF24] shadow-[0_0_0_1px_rgba(9,9,11,0.85)]',
    text: 'text-[#FDE68A]',
  },
  danger: {
    fill: 'bg-[#F87171]',
    marker: 'bg-[#F87171] shadow-[0_0_0_1px_rgba(9,9,11,0.85)]',
    text: 'text-[#FCA5A5]',
  },
  neutral: {
    fill: 'bg-zinc-700',
    marker: 'bg-zinc-400 shadow-[0_0_0_1px_rgba(9,9,11,0.85)]',
    text: 'text-zinc-400',
  },
};

export function QuotaBar({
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
    <div className="space-y-1.5">
      {/* Label + Used / Left */}
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11.5px] font-medium text-zinc-400">{label}</span>

        {usingCredits ? (
          <span
            className={`font-mono text-xs font-semibold text-[#F87171] tabular-nums ${
              privacyShield ? 'privacy-blur' : 'privacy-clear'
            }`}
          >
            Using Credits
            {creditsBalanceUsd !== null ? ` · ${formatCurrency(creditsBalanceUsd, privacyShield)}` : ''}
          </span>
        ) : usedPercent === null ? (
          <span className="font-mono text-xs text-zinc-500">—</span>
        ) : (
          <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
            <span className={`text-xs font-semibold ${colors.text}`}>{clampedUsed}% used</span>
            <span className="text-[10.5px] text-zinc-500">· {leftPct}% left</span>
          </div>
        )}
      </div>

      {/* Track + Used Bar + Time-Interval Marker */}
      <div
        className="relative h-2 w-full rounded-full bg-white/[0.08]"
        title={
          pacing.elapsedPercent !== null
            ? `Time elapsed: ${Math.round(pacing.elapsedPercent)}% · Used: ${usedPercent ?? 0}%`
            : usedPercent !== null
              ? `Used: ${usedPercent}%`
              : 'Waiting for data'
        }
      >
        <div
          className={`h-full rounded-full transition-all duration-300 ${colors.fill}`}
          style={{ width: `${usedPercent === null ? 0 : Math.max(clampedUsed > 0 ? 2 : 0, clampedUsed)}%` }}
        />

        {pacing.elapsedPercent !== null && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute -top-[3px] -bottom-[3px] w-[2.5px] -translate-x-1/2 rounded-full transition-all duration-300 ${colors.marker}`}
            style={{ left: `${Math.min(99, Math.max(1, pacing.elapsedPercent))}%` }}
          />
        )}
      </div>

      {/* Reset Countdown (turns RED when under-use won't finish before reset) */}
      <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums">
        <span
          className={pacing.underpaceWarning ? 'font-medium text-[#F87171]' : 'text-zinc-500'}
          title={
            pacing.underpaceWarning && pacing.projectedFinalPercent !== null
              ? `At current average pace (~${pacing.projectedFinalPercent}% used by reset), unused quota will expire — speed up.`
              : undefined
          }
        >
          {resetsAt ? formatCountdown(resetsAt, nowMs) : 'Full capacity'}
        </span>

        {pacing.underpaceWarning && (
          <span className="text-[10px] font-medium text-[#F87171]/85">
            Won&apos;t finish in time
          </span>
        )}
      </div>
    </div>
  );
}
