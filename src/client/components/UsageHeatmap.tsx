import { useMemo, useState } from 'react';
import type { ProviderId, ProviderView } from '../../shared/types.js';
import { formatCurrency, formatTokens } from '../lib/format.js';

interface UsageHeatmapProps {
  providers: ProviderView[];
  privacyShield: boolean;
}

const FILTER_OPTIONS: Array<{ id: 'all' | ProviderId; label: string }> = [
  { id: 'all', label: 'All Pools' },
  { id: 'anthropic', label: 'Claude' },
  { id: 'openai', label: 'Codex' },
  { id: 'antigravity', label: 'Antigravity' },
  { id: 'gemini', label: 'Gemini' },
];

export function UsageHeatmap({ providers, privacyShield }: UsageHeatmapProps) {
  const [filter, setFilter] = useState<'all' | ProviderId>('all');
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);

  const days = useMemo(() => {
    const selected = filter === 'all' ? providers : providers.filter((p) => p.id === filter);
    const map = new Map<
      string,
      { date: string; tokens: number; sessions: number; apiValueUsd: number }
    >();

    for (const p of selected) {
      for (const d of p.daily7d) {
        const prev = map.get(d.date) ?? { date: d.date, tokens: 0, sessions: 0, apiValueUsd: 0 };
        prev.tokens += d.tokens;
        prev.sessions += d.sessions;
        prev.apiValueUsd += d.apiValueUsd;
        map.set(d.date, prev);
      }
    }

    return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
  }, [providers, filter]);

  const maxScore = useMemo(() => {
    let m = 0;
    for (const d of days) {
      const score = d.tokens > 0 ? d.tokens : d.sessions * 100_000;
      if (score > m) m = score;
    }
    return Math.max(1, m);
  }, [days]);

  const intensityClass = (tokens: number, sessions: number) => {
    const score = tokens > 0 ? tokens : sessions * 100_000;
    if (score <= 0) return 'bg-white/[0.04] border-white/6';
    const r = score / maxScore;
    if (r >= 0.8) return 'bg-[#34D399]/80 border-[#34D399]/60';
    if (r >= 0.55) return 'bg-[#34D399]/55 border-[#34D399]/40';
    if (r >= 0.3) return 'bg-[#34D399]/30 border-[#34D399]/25';
    return 'bg-[#34D399]/14 border-[#34D399]/20';
  };

  const totalTokens = days.reduce((s, d) => s + d.tokens, 0);
  const totalSessions = days.reduce((s, d) => s + d.sessions, 0);
  const totalApiUsd = days.reduce((s, d) => s + d.apiValueUsd, 0);

  const activeDay = days.find((d) => d.date === hoveredDate) ?? days[days.length - 1];

  return (
    <section className="rounded-xl border border-white/8 bg-[#111114] p-5" aria-label="7-day usage heatmap">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            7-Day Activity Heatmap
          </h2>
          <p className="mt-1 font-mono text-[11px] text-zinc-500 tabular-nums">
            {totalTokens > 0 ? `${formatTokens(totalTokens)} tokens` : `${totalSessions} sessions`} ·{' '}
            {totalSessions} sessions ·{' '}
            <span className={privacyShield ? 'privacy-blur' : 'privacy-clear'}>
              {formatCurrency(totalApiUsd, privacyShield)} API val
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-white/10 bg-[#09090B] p-0.5">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilter(opt.id)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                filter === opt.id
                  ? 'bg-white/[0.12] text-zinc-100'
                  : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* 7-day cells */}
      <div className="mt-4 grid grid-cols-7 gap-2">
        {days.map((day) => {
          const dt = new Date(`${day.date}T12:00:00`);
          const weekday = dt.toLocaleDateString('en-US', { weekday: 'short' });
          const shortDate = day.date.slice(5);
          const isHovered = hoveredDate === day.date;

          return (
            <button
              key={day.date}
              type="button"
              onMouseEnter={() => setHoveredDate(day.date)}
              onMouseLeave={() => setHoveredDate(null)}
              onFocus={() => setHoveredDate(day.date)}
              className={`group flex flex-col items-start rounded-lg border p-2.5 text-left transition-all ${intensityClass(
                day.tokens,
                day.sessions,
              )} ${isHovered ? 'ring-1 ring-zinc-300/60' : ''}`}
            >
              <span className="font-mono text-[10px] font-medium text-zinc-300/90">
                {weekday}
              </span>
              <span className="mt-3 font-mono text-[11px] font-semibold text-zinc-50 tabular-nums">
                {day.tokens > 0 ? formatTokens(day.tokens) : day.sessions > 0 ? `${day.sessions}s` : '—'}
              </span>
              <span className="mt-0.5 font-mono text-[9.5px] text-zinc-300/70 tabular-nums">
                {shortDate}
              </span>
            </button>
          );
        })}
      </div>

      {/* Detail Strip */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/6 pt-2.5 font-mono text-[11px] text-zinc-400 tabular-nums">
        {activeDay ? (
          <span>
            {activeDay.date}:{' '}
            <strong className="font-medium text-zinc-200">
              {activeDay.tokens > 0 ? `${formatTokens(activeDay.tokens)} tokens` : `${activeDay.sessions} sessions`}
            </strong>{' '}
            · {activeDay.sessions} sessions ·{' '}
            <span className={privacyShield ? 'privacy-blur' : 'privacy-clear'}>
              {formatCurrency(activeDay.apiValueUsd, privacyShield)}
            </span>
          </span>
        ) : (
          <span>No recent activity recorded</span>
        )}
        <div className="flex items-center gap-1.5 text-[10px] text-zinc-500">
          <span>Less</span>
          <span className="h-2.5 w-2.5 rounded-[2px] border border-white/10 bg-white/[0.04]" />
          <span className="h-2.5 w-2.5 rounded-[2px] bg-[#34D399]/18" />
          <span className="h-2.5 w-2.5 rounded-[2px] bg-[#34D399]/35" />
          <span className="h-2.5 w-2.5 rounded-[2px] bg-[#34D399]/60" />
          <span className="h-2.5 w-2.5 rounded-[2px] bg-[#34D399]/85" />
          <span>More</span>
        </div>
      </div>
    </section>
  );
}
