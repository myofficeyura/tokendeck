import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type {
  DisplayMode,
  ProviderId,
  ProviderManualState,
  ProviderView,
} from '../../shared/types.js';
import { isoToDatetimeLocalValue } from '../lib/format.js';

interface ManualSyncDrawerProps {
  provider: ProviderView | null;
  customPath: string;
  onClose: () => void;
  onSave: (
    providerId: ProviderId,
    manual: ProviderManualState,
    customPath: string | null,
  ) => Promise<void>;
}

export function ManualSyncDrawer({
  provider,
  customPath,
  onClose,
  onSave,
}: ManualSyncDrawerProps) {
  const [fiveHourPct, setFiveHourPct] = useState('');
  const [fiveHourReset, setFiveHourReset] = useState('');
  const [weeklyPct, setWeeklyPct] = useState('');
  const [creditsUsd, setCreditsUsd] = useState('');
  const [usingCredits, setUsingCredits] = useState<string>('auto');
  const [planLabel, setPlanLabel] = useState('');
  const [monthlySub, setMonthlySub] = useState('');
  const [displayOverride, setDisplayOverride] = useState<string>('inherit');
  const [pathInput, setPathInput] = useState('');
  const [geminiSubPct, setGeminiSubPct] = useState('');
  const [geminiSubReset, setGeminiSubReset] = useState('');
  const [claudeGptSubPct, setClaudeGptSubPct] = useState('');
  const [claudeGptSubReset, setClaudeGptSubReset] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!provider) return;
    setFiveHourPct(provider.fiveHour.usedPercent !== null ? String(provider.fiveHour.usedPercent) : '');
    setFiveHourReset(isoToDatetimeLocalValue(provider.fiveHour.resetsAt));
    setWeeklyPct(provider.weekly.usedPercent !== null ? String(provider.weekly.usedPercent) : '');
    setCreditsUsd(provider.credits.balanceUsd !== null ? String(provider.credits.balanceUsd) : '');
    setUsingCredits('auto');
    setPlanLabel(provider.planLabel ?? '');
    setMonthlySub(String(provider.monthlySubUsd));
    setDisplayOverride(provider.displayModeOverride ?? 'inherit');
    setPathInput(customPath);

    if (provider.subQuotas) {
      const g = provider.subQuotas.find((s) => s.id === 'gemini');
      const c = provider.subQuotas.find((s) => s.id === 'claude_gpt');
      setGeminiSubPct(g?.usedPercent !== null && g?.usedPercent !== undefined ? String(g.usedPercent) : '');
      setGeminiSubReset(isoToDatetimeLocalValue(g?.resetsAt ?? null));
      setClaudeGptSubPct(c?.usedPercent !== null && c?.usedPercent !== undefined ? String(c.usedPercent) : '');
      setClaudeGptSubReset(isoToDatetimeLocalValue(c?.resetsAt ?? null));
    }
  }, [provider, customPath]);

  if (!provider) return null;

  const parseNum = (v: string): number | null => {
    const trimmed = v.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  };

  const toIso = (v: string): string | null => {
    if (!v.trim()) return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  };

  const applyPreset = (pct: number, resetHours: number | null) => {
    setFiveHourPct(String(pct));
    if (resetHours !== null) {
      setFiveHourReset(isoToDatetimeLocalValue(new Date(Date.now() + resetHours * 3600_000).toISOString()));
    } else {
      setFiveHourReset('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const patch: ProviderManualState = {
        fiveHourUsedPercent: parseNum(fiveHourPct),
        fiveHourResetsAt: toIso(fiveHourReset),
        weeklyUsedPercent: parseNum(weeklyPct),
        creditsBalanceUsd: parseNum(creditsUsd),
        usingCreditsOverride:
          usingCredits === 'true' ? true : usingCredits === 'false' ? false : null,
        planLabel: planLabel.trim() || null,
        monthlySubUsd: parseNum(monthlySub),
        displayModeOverride:
          displayOverride === 'inherit' ? null : (displayOverride as DisplayMode),
      };

      if (provider.id === 'antigravity') {
        patch.subQuotas = {
          gemini: {
            usedPercent: parseNum(geminiSubPct),
            resetsAt: toIso(geminiSubReset),
          },
          claude_gpt: {
            usedPercent: parseNum(claudeGptSubPct),
            resetsAt: toIso(claudeGptSubReset),
          },
        };
      }

      await onSave(provider.id, patch, pathInput.trim() || null);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-[2px]">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Sync ${provider.name}`}
        className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-white/10 bg-[#0D0D10]"
      >
        <div className="flex items-center justify-between border-b border-white/8 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">Sync {provider.name}</h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              {provider.poolTag} · {provider.subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sync drawer"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Quick Presets */}
          <div>
            <label className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              1-Click Presets
            </label>
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              <button
                type="button"
                onClick={() => applyPreset(0, null)}
                className="rounded-md border border-white/10 bg-[#18181B] px-2 py-1.5 font-mono text-[11px] text-[#6EE7B7] hover:bg-white/[0.08]"
              >
                0% Ready
              </button>
              <button
                type="button"
                onClick={() => applyPreset(50, 3)}
                className="rounded-md border border-white/10 bg-[#18181B] px-2 py-1.5 font-mono text-[11px] text-zinc-200 hover:bg-white/[0.08]"
              >
                50% Used
              </button>
              <button
                type="button"
                onClick={() => applyPreset(85, 2)}
                className="rounded-md border border-[#FBBF24]/25 bg-[#FBBF24]/10 px-2 py-1.5 font-mono text-[11px] text-[#FDE68A] hover:bg-[#FBBF24]/20"
              >
                85% Warn
              </button>
              <button
                type="button"
                onClick={() => applyPreset(100, 2)}
                className="rounded-md border border-[#F87171]/25 bg-[#F87171]/10 px-2 py-1.5 font-mono text-[11px] text-[#FCA5A5] hover:bg-[#F87171]/20"
              >
                100% Cap
              </button>
            </div>
          </div>

          {provider.id === 'antigravity' ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-white/8 bg-[#111114] p-3.5 space-y-3">
                <p className="text-xs font-medium text-zinc-200">Gemini Models (Sub-Quota)</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-zinc-500">Used %</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={geminiSubPct}
                      onChange={(e) => setGeminiSubPct(e.target.value)}
                      placeholder="e.g. 60"
                      className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-xs text-zinc-100 outline-none focus:border-zinc-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-zinc-500">Resets at</label>
                    <input
                      type="datetime-local"
                      value={geminiSubReset}
                      onChange={(e) => setGeminiSubReset(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-2 py-1.5 font-mono text-[11px] text-zinc-100 outline-none focus:border-zinc-500"
                    />
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-white/8 bg-[#111114] p-3.5 space-y-3">
                <p className="text-xs font-medium text-zinc-200">Claude / GPT Models (Sub-Quota)</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-zinc-500">Used %</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={claudeGptSubPct}
                      onChange={(e) => setClaudeGptSubPct(e.target.value)}
                      placeholder="e.g. 35"
                      className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-xs text-zinc-100 outline-none focus:border-zinc-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-zinc-500">Resets at</label>
                    <input
                      type="datetime-local"
                      value={claudeGptSubReset}
                      onChange={(e) => setClaudeGptSubReset(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-2 py-1.5 font-mono text-[11px] text-zinc-100 outline-none focus:border-zinc-500"
                    />
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] text-zinc-400">5h Window Used %</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={fiveHourPct}
                  onChange={(e) => setFiveHourPct(e.target.value)}
                  placeholder="0 – 100"
                  className="mt-1 w-full rounded-lg border border-white/10 bg-[#111114] px-3 py-2 font-mono text-xs text-zinc-100 outline-none focus:border-zinc-500"
                />
              </div>
              <div>
                <label className="text-[11px] text-zinc-400">5h Reset Timer</label>
                <input
                  type="datetime-local"
                  value={fiveHourReset}
                  onChange={(e) => setFiveHourReset(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/10 bg-[#111114] px-2.5 py-2 font-mono text-[11px] text-zinc-100 outline-none focus:border-zinc-500"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] text-zinc-400">Weekly Cap Used %</label>
              <input
                type="number"
                min={0}
                max={100}
                value={weeklyPct}
                onChange={(e) => setWeeklyPct(e.target.value)}
                placeholder="0 – 100"
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#111114] px-3 py-2 font-mono text-xs text-zinc-100 outline-none focus:border-zinc-500"
              />
            </div>
            <div>
              <label className="text-[11px] text-zinc-400">Extra Credits Balance ($)</label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={creditsUsd}
                onChange={(e) => setCreditsUsd(e.target.value)}
                placeholder="e.g. 14.20"
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#111114] px-3 py-2 font-mono text-xs text-zinc-100 outline-none focus:border-zinc-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] text-zinc-400">Credit Overflow State</label>
              <select
                value={usingCredits}
                onChange={(e) => setUsingCredits(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#111114] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-zinc-500"
              >
                <option value="auto">Auto (when 100% + credits)</option>
                <option value="true">Force Using Credits</option>
                <option value="false">Force Not Using Credits</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] text-zinc-400">Card Display Override</label>
              <select
                value={displayOverride}
                onChange={(e) => setDisplayOverride(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#111114] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-zinc-500"
              >
                <option value="inherit">Use Global Setting</option>
                <option value="both">Both ($ · %)</option>
                <option value="percent">Percentage Only</option>
                <option value="dollars">Dollar Balance Only</option>
                <option value="compact">Compact</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] text-zinc-400">Plan Label</label>
              <input
                type="text"
                value={planLabel}
                onChange={(e) => setPlanLabel(e.target.value)}
                placeholder="Pro / Plus / Max"
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#111114] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-zinc-500"
              />
            </div>
            <div>
              <label className="text-[11px] text-zinc-400">Monthly Sub Cost ($)</label>
              <input
                type="number"
                min={0}
                step="1"
                value={monthlySub}
                onChange={(e) => setMonthlySub(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#111114] px-3 py-2 font-mono text-xs text-zinc-100 outline-none focus:border-zinc-500"
              />
            </div>
          </div>

          <div>
            <label className="text-[11px] text-zinc-400">
              Custom Local Log / Snapshot Path (optional)
            </label>
            <input
              type="text"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              placeholder={provider.pathsChecked[0] ?? '~/.claude/projects'}
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#111114] px-3 py-2 font-mono text-[11px] text-zinc-200 outline-none focus:border-zinc-500"
            />
            {provider.note && (
              <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">{provider.note}</p>
            )}
          </div>

          <div className="sticky bottom-0 flex items-center justify-end gap-2 border-t border-white/8 bg-[#0D0D10] pt-4 pb-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/10 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-white/[0.06]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Save Sync'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
