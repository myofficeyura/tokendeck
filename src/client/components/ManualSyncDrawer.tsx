import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, Sparkles, X } from 'lucide-react';
import type {
  DisplayMode,
  ProviderId,
  ProviderManualState,
  ProviderView,
} from '../../shared/types.js';
import { parseSmartPaste } from '../../shared/smartPaste.js';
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

const USAGE_URLS: Partial<Record<ProviderId, { label: string; url: string }>> = {
  anthropic: { label: 'Open Claude Usage', url: 'https://claude.ai/settings/usage' },
  openai: { label: 'Open Codex Usage', url: 'https://chatgpt.com/codex/settings/usage' },
  gemini: { label: 'Open Gemini', url: 'https://gemini.google.com' },
};

export function ManualSyncDrawer({
  provider,
  customPath,
  onClose,
  onSave,
}: ManualSyncDrawerProps) {
  const [pasteText, setPasteText] = useState('');
  const [showManual, setShowManual] = useState(false);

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
    setPasteText('');
    setShowManual(false);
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

  const parsed = useMemo(() => {
    if (!provider || !pasteText.trim()) return { patch: {}, summary: [] as string[] };
    return parseSmartPaste(pasteText, provider.id);
  }, [pasteText, provider]);

  if (!provider) return null;

  const usageLink = USAGE_URLS[provider.id];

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

  const handleInstantPreset = async (pct: number, resetHours: number | null) => {
    setSaving(true);
    try {
      const resetsAt =
        resetHours !== null ? new Date(Date.now() + resetHours * 3600_000).toISOString() : null;
      const patch: ProviderManualState =
        provider.id === 'antigravity'
          ? {
              subQuotas: {
                gemini: { usedPercent: pct, resetsAt },
                claude_gpt: { usedPercent: pct, resetsAt },
              },
            }
          : {
              fiveHourUsedPercent: pct,
              fiveHourResetsAt: resetsAt,
              ...(pct < 100 ? { usingCreditsOverride: false } : {}),
            };
      await onSave(provider.id, patch, pathInput.trim() || null);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleApplyPaste = async () => {
    if (parsed.summary.length === 0) return;
    setSaving(true);
    try {
      await onSave(provider.id, parsed.patch, pathInput.trim() || null);
      onClose();
    } finally {
      setSaving(false);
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
            <h2 className="text-sm font-semibold text-zinc-100">Calibrate {provider.name}</h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              {provider.syncLabel} · {provider.poolTag}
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

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* 1. Smart Paste (Zero-Typing Calibration) */}
          <div className="rounded-xl border border-white/10 bg-[#111114] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-[#34D399]" />
                <span className="text-xs font-semibold text-zinc-100">Smart Paste</span>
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
              placeholder={
                provider.id === 'antigravity'
                  ? 'Paste lines like: "Gemini 88% resets in 1h 12m" and "Claude 41%"'
                  : 'Copy & paste anything from /usage or your plan page (e.g. "64% used · resets in 2h 14m · weekly 42% · $14.20 credits")'
              }
              className="w-full resize-none rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-zinc-500"
            />

            {parsed.summary.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap gap-1.5">
                  {parsed.summary.map((item) => (
                    <span
                      key={item}
                      className="rounded-md border border-[#34D399]/25 bg-[#34D399]/10 px-2 py-0.5 font-mono text-[10.5px] text-[#6EE7B7]"
                    >
                      {item}
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleApplyPaste}
                  className="w-full rounded-lg bg-zinc-100 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white disabled:opacity-60"
                >
                  {saving ? 'Saving…' : 'Apply & Save'}
                </button>
              </div>
            )}
          </div>

          {/* 2. 1-Tap Instant Status (saves immediately) */}
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              1-Tap Instant Status
            </p>
            <div className="mt-2 grid grid-cols-4 gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleInstantPreset(0, null)}
                className="rounded-lg border border-white/10 bg-[#18181B] px-2 py-2.5 font-mono text-[11px] font-medium text-[#6EE7B7] transition-colors hover:bg-white/[0.08] disabled:opacity-60"
              >
                0% Ready
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleInstantPreset(50, 3)}
                className="rounded-lg border border-white/10 bg-[#18181B] px-2 py-2.5 font-mono text-[11px] font-medium text-zinc-200 transition-colors hover:bg-white/[0.08] disabled:opacity-60"
              >
                50%
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleInstantPreset(85, 2)}
                className="rounded-lg border border-[#FBBF24]/25 bg-[#FBBF24]/10 px-2 py-2.5 font-mono text-[11px] font-medium text-[#FDE68A] transition-colors hover:bg-[#FBBF24]/20 disabled:opacity-60"
              >
                85% Warn
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleInstantPreset(100, 2)}
                className="rounded-lg border border-[#F87171]/25 bg-[#F87171]/10 px-2 py-2.5 font-mono text-[11px] font-medium text-[#FCA5A5] transition-colors hover:bg-[#F87171]/20 disabled:opacity-60"
              >
                100% Cap
              </button>
            </div>
          </div>

          {/* 3. Collapsible Fine-Tune Accordion */}
          <div className="rounded-xl border border-white/8 bg-[#111114]/70">
            <button
              type="button"
              onClick={() => setShowManual((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-medium text-zinc-300 hover:text-zinc-100"
            >
              <span>Fine-tune manually (optional)</span>
              {showManual ? (
                <ChevronUp className="h-4 w-4 text-zinc-500" />
              ) : (
                <ChevronDown className="h-4 w-4 text-zinc-500" />
              )}
            </button>

            {showManual && (
              <form onSubmit={handleSubmit} className="space-y-4 border-t border-white/8 px-4 py-4">
                {provider.id === 'antigravity' ? (
                  <div className="space-y-3">
                    <div className="rounded-lg border border-white/8 bg-[#0D0D10] p-3 space-y-2.5">
                      <p className="text-xs font-medium text-zinc-200">Gemini Models</p>
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="text-[11px] text-zinc-500">Used %</label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={geminiSubPct}
                            onChange={(e) => setGeminiSubPct(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-xs text-zinc-100 outline-none"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-zinc-500">Resets at</label>
                          <input
                            type="datetime-local"
                            value={geminiSubReset}
                            onChange={(e) => setGeminiSubReset(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-2 py-1.5 font-mono text-[11px] text-zinc-100 outline-none"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="rounded-lg border border-white/8 bg-[#0D0D10] p-3 space-y-2.5">
                      <p className="text-xs font-medium text-zinc-200">Claude / GPT Models</p>
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="text-[11px] text-zinc-500">Used %</label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={claudeGptSubPct}
                            onChange={(e) => setClaudeGptSubPct(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-xs text-zinc-100 outline-none"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-zinc-500">Resets at</label>
                          <input
                            type="datetime-local"
                            value={claudeGptSubReset}
                            onChange={(e) => setClaudeGptSubReset(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-2 py-1.5 font-mono text-[11px] text-zinc-100 outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] text-zinc-400">5h Used %</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={fiveHourPct}
                        onChange={(e) => setFiveHourPct(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-1.5 font-mono text-xs text-zinc-100 outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-zinc-400">5h Reset Timer</label>
                      <input
                        type="datetime-local"
                        value={fiveHourReset}
                        onChange={(e) => setFiveHourReset(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-2 py-1.5 font-mono text-[11px] text-zinc-100 outline-none"
                      />
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-zinc-400">Weekly Used %</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={weeklyPct}
                      onChange={(e) => setWeeklyPct(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-1.5 font-mono text-xs text-zinc-100 outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-zinc-400">Extra Credits ($)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={creditsUsd}
                      onChange={(e) => setCreditsUsd(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-1.5 font-mono text-xs text-zinc-100 outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-zinc-400">Overflow State</label>
                    <select
                      value={usingCredits}
                      onChange={(e) => setUsingCredits(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 text-xs text-zinc-100 outline-none"
                    >
                      <option value="auto">Auto</option>
                      <option value="true">Using Credits</option>
                      <option value="false">Not Using Credits</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-zinc-400">Display Override</label>
                    <select
                      value={displayOverride}
                      onChange={(e) => setDisplayOverride(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 text-xs text-zinc-100 outline-none"
                    >
                      <option value="inherit">Global</option>
                      <option value="both">Both ($ · %)</option>
                      <option value="percent">% Only</option>
                      <option value="dollars">$ Only</option>
                      <option value="compact">Slim</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-zinc-400">Plan (e.g. Max 5x)</label>
                    <input
                      type="text"
                      value={planLabel}
                      onChange={(e) => setPlanLabel(e.target.value)}
                      placeholder="Pro / Max 5x"
                      className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-1.5 text-xs text-zinc-100 outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-zinc-400">Monthly Sub ($)</label>
                    <input
                      type="number"
                      min={0}
                      value={monthlySub}
                      onChange={(e) => setMonthlySub(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-1.5 font-mono text-xs text-zinc-100 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] text-zinc-400">Custom Log Path</label>
                  <input
                    type="text"
                    value={pathInput}
                    onChange={(e) => setPathInput(e.target.value)}
                    placeholder={provider.pathsChecked[0] ?? '~/.claude/projects'}
                    className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-1.5 font-mono text-[11px] text-zinc-200 outline-none"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/[0.06]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-lg bg-zinc-100 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-60"
                  >
                    {saving ? 'Saving…' : 'Save'}
                  </button>
                </div>
              </form>
            )}
          </div>

          {provider.note && (
            <p className="px-1 text-[11px] leading-relaxed text-zinc-500">{provider.note}</p>
          )}
        </div>
      </div>
    </div>
  );
}
