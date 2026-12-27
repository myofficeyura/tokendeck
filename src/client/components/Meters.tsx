import type { PaceColor } from '../../shared/pacing.js';

export type MeterStyle = 'bars' | 'gauge';

interface MeterProps {
  usedPercent: number | null;
  /** How much of the time window has passed: the white mark, in both styles */
  timePercent: number | null;
  paceColor: PaceColor;
  className: string;
}

const PACE_COLORS: Record<PaceColor, string> = {
  healthy: 'text-[#34D399]',
  warning: 'text-[#FBBF24]',
  danger: 'text-[#F87171]',
  neutral: 'text-zinc-500',
};

export function BarMeter({ usedPercent, timePercent, paceColor, className }: MeterProps) {
  return (
    <div className={`relative ${PACE_COLORS[paceColor]} ${className}`}>
      <div className="absolute inset-0 overflow-hidden rounded-lg bg-white/[0.09] [@media(max-height:520px)]:rounded-[5px]">
        <div
          className="h-full rounded-r-[4px] bg-current transition-[width] duration-300"
          style={{ width: `${usedPercent ? Math.max(1.5, usedPercent) : 0}%` }}
        />
      </div>
      {timePercent !== null && (
        <div
          className="absolute -inset-y-[3px] w-[3px] -translate-x-1/2 rounded-full bg-zinc-50 ring-2 ring-[#0B0B0E] transition-[left] duration-300 lg:w-1"
          style={{ left: `${Math.min(99, Math.max(1, timePercent))}%` }}
        />
      )}
    </div>
  );
}

// The dial is centred on 0,0 and sweeps 240 degrees, from 8 o'clock (0%) to 4 o'clock (100%)
const ARC = 'M -77.94 45 A 90 90 0 1 1 77.94 45';
const TICKS = Array.from({ length: 11 }, (_, i) => i * 10);
const turnTo = (percent: number) => `rotate(${percent * 2.4 - 120}deg)`;

export function GaugeMeter({ usedPercent, timePercent, paceColor, className }: MeterProps) {
  return (
    <svg
      viewBox="-106 -106 212 172"
      role="img"
      aria-label={usedPercent === null ? 'Usage unknown' : `${usedPercent}% used`}
      className={`${PACE_COLORS[paceColor]} ${className}`}
    >
      <path d={ARC} fill="none" strokeWidth={22} className="stroke-white/[0.09]" />
      {TICKS.map((percent) => (
        <line
          key={percent}
          y1={-74}
          y2={percent % 50 === 0 ? -62 : -68}
          strokeWidth={percent % 50 === 0 ? 3 : 2}
          className="stroke-zinc-600"
          style={{ transform: turnTo(percent) }}
        />
      ))}
      <path
        d={ARC}
        fill="none"
        pathLength={100}
        stroke="currentColor"
        strokeWidth={22}
        className="transition-[stroke-dasharray] duration-300"
        style={{ strokeDasharray: `${usedPercent ?? 0} 100` }}
      />
      {timePercent !== null && (
        <g className="transition-transform duration-300" style={{ transform: turnTo(timePercent) }}>
          <line y1={-105} y2={-75} strokeWidth={9} className="stroke-[#0B0B0E]" />
          <line y1={-105} y2={-75} strokeWidth={4.5} className="stroke-zinc-50" />
        </g>
      )}
      {usedPercent !== null && (
        <path
          d="M -5 0 L -1.5 -80 L 1.5 -80 L 5 0 Z"
          fill="currentColor"
          className="transition-transform duration-300"
          style={{ transform: turnTo(usedPercent) }}
        />
      )}
      <circle r={9} fill="currentColor" />
      <circle r={3.5} className="fill-[#0B0B0E]" />
      <text
        y={61}
        textAnchor="middle"
        className={`font-mono text-[38px] font-semibold ${usedPercent === null ? 'fill-zinc-500' : 'fill-zinc-50'}`}
      >
        {usedPercent === null ? '—' : `${usedPercent}%`}
      </text>
    </svg>
  );
}
