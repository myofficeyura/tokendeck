import { FAST_SPEED, type PaceColor } from '../../shared/pacing.js';

export type MeterStyle = 'gauge' | 'bars';

interface MeterProps {
  usedPercent: number | null;
  /** How much of the time window has passed: the white mark, in both styles */
  timePercent: number | null;
  /** 1 uses exactly 100% in one window: the needle, or how far the light part of a bar reaches */
  speed: number | null;
  paceColor: PaceColor;
  className: string;
}

const PACE_COLORS: Record<PaceColor, string> = {
  healthy: 'text-[#34D399]',
  warning: 'text-[#FBBF24]',
  danger: 'text-[#F87171]',
  neutral: 'text-zinc-500',
};

export function BarMeter({ usedPercent, timePercent, speed, paceColor, className }: MeterProps) {
  // Where usage ends up at the reset if this speed goes on
  const forecast = (usedPercent ?? 0) + (speed ?? 0) * (100 - (timePercent ?? 100));
  return (
    <div className={`relative ${PACE_COLORS[paceColor]} ${className}`}>
      <div className="absolute inset-0 overflow-hidden rounded-lg bg-white/[0.09]">
        <div
          className="absolute inset-y-0 left-0 bg-current opacity-30 transition-[width] duration-300"
          style={{ width: `${Math.min(100, forecast)}%` }}
        />
        <div
          className="absolute inset-y-0 left-0 rounded-r-[4px] bg-current transition-[width] duration-300"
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
const turnTo = (percent: number) => `rotate(${percent * 2.4 - 120}deg)`;
// The needle has a scale of its own on the same sweep: 0 to 2, so the normal speed points straight up
const SPEED_TICKS = Array.from({ length: 9 }, (_, i) => i / 4);
const speedToPercent = (speed: number) => Math.min(100, speed * 50);

export function GaugeMeter({ usedPercent, timePercent, speed, paceColor, className }: MeterProps) {
  return (
    <svg
      viewBox="-106 -106 212 172"
      role="img"
      aria-label={
        (usedPercent === null ? 'Usage unknown' : `${usedPercent}% used`) +
        (speed === null ? '' : `, speed ${speed.toFixed(1)}`)
      }
      className={`${PACE_COLORS[paceColor]} ${className}`}
    >
      <path d={ARC} fill="none" strokeWidth={22} className="stroke-white/[0.09]" />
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
      {SPEED_TICKS.map((tick) => (
        <line
          key={tick}
          y1={-73}
          y2={tick % 1 === 0 ? -61 : -66}
          strokeWidth={tick % 1 === 0 ? 3.5 : 2.5}
          className={tick >= FAST_SPEED ? 'stroke-[#F87171]' : 'stroke-zinc-500'}
          style={{ transform: turnTo(speedToPercent(tick)) }}
        />
      ))}
      {speed !== null && (
        <path
          d="M -5 0 L -1.5 -70 L 1.5 -70 L 5 0 Z"
          className="fill-zinc-50 transition-transform duration-300"
          style={{ transform: turnTo(speedToPercent(speed)) }}
        />
      )}
      <circle r={9} className={speed === null ? 'fill-zinc-600' : 'fill-zinc-50'} />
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
