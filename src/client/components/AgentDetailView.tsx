import { useMemo, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  Plug,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type { DashboardResponse, ProviderId, ProviderManualState, ProviderView } from '../../shared/types.js';
import { parseSmartPaste } from '../../shared/smartPaste.js';
import {
  formatRelativeTime,
  formatShortEndDate,
  formatTokens,
  getSyncStatus,
  STATUS_COLORS,
} from '../lib/format.js';
import type { MeterStyle } from './Meters.tsx';
import { QuotaBar } from './QuotaBar.tsx';

export type DetailSection = 'overview' | 'sync' | 'activity';
type ActivityRange = '7d' | '30d' | 'lifetime' | 'custom';

interface AgentDetailViewProps {
  provider: ProviderView;
  meterStyle: MeterStyle;
  mode: DashboardResponse['mode'];
  section: DetailSection;
  customPath: string;
  privacyShield: boolean;
  nowMs: number;
  installingHook: boolean;
  onSectionChange: (section: DetailSection) => void;
  /** Resolves to whether the save worked; `customPath` is only passed when it was edited */
  onSaveManual: (
    providerId: ProviderId,
    manual: ProviderManualState,
    customPath?: string,
  ) => Promise<boolean>;
  onInstallClaudeHook: () => void;
}

const USAGE_URLS: Partial<Record<ProviderId, { label: string; url: string }>> = {
  anthropic: { label: 'claude.ai/settings/usage', url: 'https://claude.ai/settings/usage' },
  openai: { label: 'chatgpt.com/codex/settings/usage', url: 'https://chatgpt.com/codex/settings/usage' },
};

const SYNC_SOURCES: Record<ProviderId, { name: string; defaultPath: string }> = {
  anthropic: { name: 'Official Claude Code CLI (`claude`), plus the optional statusLine hook', defaultPath: '~/.claude/projects' },
  openai: { name: 'Codex rollout rate_limits logs', defaultPath: '~/.codex/sessions' },
  antigravity: { name: 'Official `agy usage --json` CLI', defaultPath: '~/.gemini/antigravity' },
};

function toDateInput(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function AgentDetailView({
  provider,
  meterStyle,
  mode,
  section,
  customPath,
  privacyShield,
  nowMs,
  installingHook,
  onSectionChange,
  onSaveManual,
  onInstallClaudeHook,
}: AgentDetailViewProps) {
  const [pasteText, setPasteText] = useState('');
  // null means untouched: the field shows the live value and is left out of the save
  const [creditsInput, setCreditsInput] = useState<string | null>(null);
  const [planInput, setPlanInput] = useState<string | null>(null);
  const [pathInput, setPathInput] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [range, setRange] = useState<ActivityRange>('lifetime');
  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 14);
    return toDateInput(d);
  });
  const [customTo, setCustomTo] = useState(() => toDateInput(new Date()));

  const parsed = useMemo(() => parseSmartPaste(pasteText, provider.id), [pasteText, provider.id]);

  const filteredHistory = useMemo(() => {
    const all = [...provider.dailyHistory].sort((a, b) => b.date.localeCompare(a.date));
    if (range === 'lifetime') return all;
    if (range === 'custom') {
      return all.filter((d) => (!customFrom || d.date >= customFrom) && (!customTo || d.date <= customTo));
    }
    const daysBack = range === '7d' ? 6 : 29;
    const cutoff = new Date(nowMs);
    cutoff.setHours(0, 0, 0, 0);
    cutoff.setDate(cutoff.getDate() - daysBack);
    const cutoffKey = toDateInput(cutoff);
    return all.filter((d) => d.date >= cutoffKey);
  }, [provider.dailyHistory, range, customFrom, customTo, nowMs]);

  const rangeTotals = useMemo(() => {
    let tokens = 0;
    let sessions = 0;
    for (const d of filteredHistory) {
      tokens += d.tokens;
      sessions += d.sessions;
    }
    return { tokens, sessions };
  }, [filteredHistory]);

  const colors = STATUS_COLORS[provider.status];
  const metersLayout = meterStyle === 'gauge' ? 'grid grid-cols-2 gap-4' : 'space-y-5';
  const usageLink = USAGE_URLS[provider.id];
  const { label: syncLabel, isLive: showGreenSync } = getSyncStatus(provider, nowMs);

  const handleApplyPaste = async () => {
    setSaving(true);
    if (await onSaveManual(provider.id, parsed.patch)) setPasteText('');
    setSaving(false);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    const manual: ProviderManualState = {};
    if (planInput !== null) manual.planLabel = planInput.trim() || null;
    if (creditsInput !== null) manual.creditsBalanceUsd = creditsInput ? Number(creditsInput) : null;
    setSaving(true);
    const saved = await onSaveManual(provider.id, manual, pathInput?.trim());
    setSaving(false);
    if (!saved) return;
    setPlanInput(null);
    setCreditsInput(null);
    setPathInput(null);
    onSectionChange('overview');
  };

  if (section === 'sync') {
    return (
      <div className="view-slide-in space-y-4">
        <div className="rounded-2xl border border-white/10 bg-[#111114] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">Automatic Live Sync</h2>
              <p className="mt-0.5 text-xs text-zinc-500">{SYNC_SOURCES[provider.id].name}</p>
            </div>
            <span
              className={`rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] ${
                showGreenSync
                  ? 'border-[#34D399]/30 bg-[#34D399]/10 text-[#6EE7B7]'
                  : 'border-white/10 bg-white/[0.04] text-zinc-300'
              }`}
            >
              {syncLabel}
            </span>
          </div>

          {provider.id === 'anthropic' && (
            <div className="rounded-xl border border-white/8 bg-[#0B0B0E] p-3.5">
              {provider.hookStatus?.installed ? (
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#34D399]" />
                  <div className="text-xs leading-relaxed text-zinc-300">
                    <p className="font-medium text-zinc-100">Official hook active</p>
                    <p className="text-zinc-500">
                      Every Claude Code prompt in a terminal also refreshes your 5h &amp; weekly % at once.
                      {provider.hookStatus.lastUpdatedAt &&
                        ` Last live ping: ${formatRelativeTime(provider.hookStatus.lastUpdatedAt, nowMs)}.`}
                    </p>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={installingHook}
                  onClick={onInstallClaudeHook}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-100 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-60"
                >
                  <Plug className="h-3.5 w-3.5" />
                  <span>{installingHook ? 'Connecting…' : 'Enable Official Claude Code Hook'}</span>
                </button>
              )}
            </div>
          )}

          {provider.note && <p className="text-xs leading-relaxed text-zinc-400">{provider.note}</p>}
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#111114] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-[#34D399]" />
              <h3 className="text-sm font-semibold text-zinc-100">Smart Paste</h3>
            </div>
            {usageLink && (
              <a
                href={usageLink.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[10.5px] text-zinc-400 hover:text-zinc-100"
              >
                <span>{usageLink.label}</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
          <textarea
            rows={3}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder='Paste from /usage (e.g. "5h 13% used resets in 2h · Weekly 41% Resets Tue 11:00 PM")'
            className="w-full resize-none rounded-xl border border-white/10 bg-[#09090B] px-3 py-2.5 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-zinc-500"
          />
          {parsed.summary.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                {parsed.summary.map((s) => (
                  <span
                    key={s}
                    className="rounded-md border border-[#34D399]/25 bg-[#34D399]/10 px-2 py-0.5 font-mono text-[10.5px] text-[#6EE7B7]"
                  >
                    {s}
                  </span>
                ))}
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={handleApplyPaste}
                className="w-full rounded-xl bg-zinc-100 py-2 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-60"
              >
                {saving ? 'Saving…' : 'Apply & Save'}
              </button>
            </div>
          )}
        </div>

        <form onSubmit={handleSavePlan} className="rounded-2xl border border-white/10 bg-[#111114] p-5 space-y-4">
          <h3 className="text-sm font-semibold text-zinc-100">Plan, Credits &amp; Path</h3>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-medium text-zinc-400">Plan Label</label>
              <input
                type="text"
                value={planInput ?? provider.planLabel ?? ''}
                onChange={(e) => setPlanInput(e.target.value)}
                placeholder="Pro / Plus / Max"
                className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-zinc-100 outline-none focus:border-zinc-500"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-zinc-400">Extra Credits ($)</label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={creditsInput ?? provider.credits.balanceUsd ?? ''}
                onChange={(e) => setCreditsInput(e.target.value)}
                placeholder="0.00"
                className={`mt-1.5 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 font-mono text-sm text-zinc-100 outline-none focus:border-zinc-500 ${
                  privacyShield ? 'privacy-blur' : 'privacy-clear'
                }`}
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-zinc-400">Local Log Path (optional)</label>
            <input
              type="text"
              value={pathInput ?? customPath}
              onChange={(e) => setPathInput(e.target.value)}
              placeholder={SYNC_SOURCES[provider.id].defaultPath}
              className={`mt-1.5 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 font-mono text-xs text-zinc-200 outline-none focus:border-zinc-500 ${
                privacyShield ? 'privacy-blur' : 'privacy-clear'
              }`}
            />
          </div>

          {(planInput ?? creditsInput ?? pathInput) !== null && (
            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-xl bg-zinc-100 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Save Settings'}
            </button>
          )}
        </form>
      </div>
    );
  }

  if (section === 'activity') {
    const maxScore = Math.max(
      1,
      ...filteredHistory.map((d) => (d.tokens > 0 ? d.tokens : d.sessions)),
    );
    const sparkMax = Math.max(1, ...provider.sparkline5h);

    return (
      <div className="view-slide-in space-y-4">
        <div className="rounded-2xl border border-white/10 bg-[#111114] p-4 space-y-3">
          <div className="grid grid-cols-4 gap-1 rounded-xl border border-white/8 bg-[#09090B] p-1">
            {(
              [
                { id: '7d', label: '7D' },
                { id: '30d', label: '30D' },
                { id: 'lifetime', label: 'Lifetime' },
                { id: 'custom', label: 'Custom' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={`rounded-lg py-1.5 font-mono text-xs font-medium transition-colors ${
                  range === opt.id
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {range === 'custom' && (
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-[10.5px] text-zinc-500">From</label>
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-xs text-zinc-100 outline-none"
                />
              </div>
              <div>
                <label className="text-[10.5px] text-zinc-500">To</label>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-xs text-zinc-100 outline-none"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="rounded-xl border border-white/8 bg-[#09090B] px-3.5 py-2.5">
              <p className="text-[10.5px] uppercase tracking-wider text-zinc-500">Tokens</p>
              <p className="mt-1 font-mono text-xl font-semibold text-zinc-50 tabular-nums">
                {formatTokens(rangeTotals.tokens)}
              </p>
            </div>
            <div className="rounded-xl border border-white/8 bg-[#09090B] px-3.5 py-2.5">
              <p className="text-[10.5px] uppercase tracking-wider text-zinc-500">Sessions</p>
              <p className="mt-1 font-mono text-xl font-semibold text-zinc-50 tabular-nums">
                {rangeTotals.sessions}
              </p>
            </div>
          </div>

          {provider.sparkline5h.some((v) => v > 0) && (
            <div className="rounded-xl border border-white/8 bg-[#09090B] px-3.5 py-3">
              <div className="mb-2 flex items-center justify-between font-mono text-[10.5px]">
                <span className="text-zinc-500">5h token velocity (30m buckets)</span>
                <span className="text-[#6EE7B7]">
                  {formatTokens(provider.burnRateTokensPerHour)}/hr
                </span>
              </div>
              <svg viewBox="0 0 200 38" className="h-9 w-full" aria-label="5-hour token velocity sparkline">
                {provider.sparkline5h.map((v, i) => {
                  const barH = Math.max(v > 0 ? 4 : 2, Math.round((v / sparkMax) * 34));
                  const x = i * 20 + 2;
                  const y = 36 - barH;
                  return (
                    <rect
                      key={i}
                      x={x}
                      y={y}
                      width={15}
                      height={barH}
                      rx={3}
                      fill={v > 0 ? '#34D399' : '#27272A'}
                      fillOpacity={v > 0 ? 0.85 : 0.6}
                    />
                  );
                })}
              </svg>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#111114] p-5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Daily Breakdown ({filteredHistory.length} days)
          </h2>

          {filteredHistory.length === 0 ? (
            <p className="py-8 text-center text-xs text-zinc-500">
              No recorded activity in this range.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {filteredHistory.map((day) => {
                const val = day.tokens > 0 ? day.tokens : day.sessions;
                const pct = val > 0 ? Math.max(4, Math.round((val / maxScore) * 100)) : 0;
                const dt = new Date(`${day.date}T12:00:00`);
                const label = dt.toLocaleDateString('en-US', {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  year: range === 'lifetime' || range === 'custom' ? 'numeric' : undefined,
                });
                return (
                  <div key={day.date} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2 font-mono text-xs tabular-nums">
                      <span className="text-zinc-400">{label}</span>
                      <span className="text-zinc-200">
                        {formatTokens(day.tokens)} tok · {day.sessions}{' '}
                        {day.sessions === 1 ? 'session' : 'sessions'}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                      <div
                        className="h-full rounded-full bg-[#34D399]/75 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="view-slide-in space-y-5">
      <div className={`rounded-2xl border bg-[#111114] p-6 ${colors.border}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                provider.status === 'unknown' && showGreenSync ? 'bg-[#34D399]' : colors.dot
              }`}
              aria-hidden="true"
            />
            <h1 className="text-xl font-semibold tracking-tight text-zinc-50">{provider.name}</h1>
            <span className="font-mono text-xs text-zinc-500 tabular-nums">
              {formatTokens(provider.tokensLifetime.total)} tok · {provider.sessionCountLifetime} sess
            </span>
            {provider.activePromo && (
              <span className="rounded border border-[#34D399]/30 bg-[#34D399]/10 px-2 py-0.5 font-mono text-[10.5px] font-medium text-[#6EE7B7]">
                {provider.activePromo.multiplier}x until {formatShortEndDate(provider.activePromo.endsAt)}
              </span>
            )}
          </div>
          <span
            className={`font-mono text-xs ${showGreenSync ? 'text-[#6EE7B7]' : 'text-zinc-400'}`}
          >
            {syncLabel}
          </span>
        </div>

        {provider.subQuotas ? (
          <div className="mt-5 space-y-5">
            {provider.subQuotas.map((sub, idx) => (
              <div
                key={sub.id}
                className={`space-y-3 ${idx > 0 ? 'border-t border-white/8 pt-4' : ''}`}
              >
                <p className="text-sm font-semibold text-zinc-200">{sub.label}</p>
                <div className={metersLayout}>
                  <QuotaBar
                    meterStyle={meterStyle}
                    label="5-hour"
                    usedPercent={sub.usedPercent}
                    resetsAt={sub.resetsAt}
                    windowMinutes={300}
                    speed={sub.speed}
                    nowMs={nowMs}
                    privacyShield={privacyShield}
                  />
                  <QuotaBar
                    meterStyle={meterStyle}
                    label="Weekly"
                    usedPercent={sub.weeklyUsedPercent}
                    resetsAt={sub.weeklyResetsAt}
                    windowMinutes={10080}
                    speed={sub.weeklySpeed}
                    nowMs={nowMs}
                    privacyShield={privacyShield}
                  />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className={`mt-5 ${metersLayout}`}>
            <QuotaBar
              meterStyle={meterStyle}
              label="5-hour"
              usedPercent={provider.fiveHour.usedPercent}
              resetsAt={provider.fiveHour.resetsAt}
              windowMinutes={provider.fiveHour.windowMinutes}
              speed={provider.fiveHour.speed}
              nowMs={nowMs}
              usingCredits={provider.credits.usingCredits}
              creditsBalanceUsd={provider.credits.balanceUsd}
              privacyShield={privacyShield}
            />
            <QuotaBar
              meterStyle={meterStyle}
              label="Weekly"
              usedPercent={provider.weekly.usedPercent}
              resetsAt={provider.weekly.resetsAt}
              windowMinutes={provider.weekly.windowMinutes}
              speed={provider.weekly.speed}
              nowMs={nowMs}
              privacyShield={privacyShield}
            />
          </div>
        )}

        {mode === 'live' && provider.id === 'anthropic' && provider.limitsUpdatedAt === null && !provider.hookStatus?.installed && (
          <button
            type="button"
            disabled={installingHook}
            onClick={onInstallClaudeHook}
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-100 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-60"
          >
            <Plug className="h-3.5 w-3.5" />
            <span>{installingHook ? 'Connecting…' : 'Enable Official Claude Code Live Sync'}</span>
          </button>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#111114] divide-y divide-white/8">
        <button
          type="button"
          onClick={() => onSectionChange('sync')}
          className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-white/[0.04]"
        >
          <div className="flex items-center gap-3">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#34D399]/10 text-[#6EE7B7]">
              <RefreshCw className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-medium text-zinc-100">Sync &amp; Credits</p>
              <p className="text-xs text-zinc-500">Live hook, paste, tier &amp; balance</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`font-mono text-[11px] ${
                showGreenSync ? 'text-[#6EE7B7]' : 'text-zinc-400'
              }`}
            >
              {provider.planLabel ?? syncLabel}
            </span>
            <ChevronRight className="h-4 w-4 text-zinc-600" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSectionChange('activity')}
          className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-white/[0.04]"
        >
          <div className="flex items-center gap-3">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.06] text-zinc-300">
              <BarChart3 className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-medium text-zinc-100">Activity &amp; Tokens</p>
              <p className="text-xs text-zinc-500">Velocity · 7D · 30D · Lifetime · Custom</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
              {formatTokens(provider.tokensLifetime.total)} · {provider.sessionCountLifetime}s
            </span>
            <ChevronRight className="h-4 w-4 text-zinc-600" />
          </div>
        </button>
      </div>
    </div>
  );
}
