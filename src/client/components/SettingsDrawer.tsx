import { useEffect, useState } from 'react';
import { Bell, FolderCheck, FolderX, X } from 'lucide-react';
import type {
  AppSettings,
  LocalPathInfo,
  ModelPricingRate,
  PromoRule,
  ProviderId,
  RoutingRule,
} from '../../shared/types.js';
import { isPromoExpired } from '../../shared/promos.js';
import { fetchLocalPaths } from '../lib/api.js';
import { isoToDatetimeLocalValue } from '../lib/format.js';

export type SettingsTab = 'routing' | 'paths' | 'pricing';

interface SettingsDrawerProps {
  open: boolean;
  initialTab?: SettingsTab;
  settings: AppSettings;
  privacyShield: boolean;
  onClose: () => void;
  onSaveSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onTestAlert: () => void;
}

const TOOL_CHOICES: Array<{ label: string; provider: ProviderId; subQuota?: string }> = [
  { label: 'Claude Code', provider: 'anthropic' },
  { label: 'Claude', provider: 'anthropic' },
  { label: 'Codex', provider: 'openai' },
  { label: 'ChatGPT', provider: 'openai' },
  { label: 'Antigravity', provider: 'antigravity', subQuota: 'gemini' },
  { label: 'Antigravity (Gemini)', provider: 'antigravity', subQuota: 'gemini' },
  { label: 'Antigravity (Claude/GPT)', provider: 'antigravity', subQuota: 'claude_gpt' },
  { label: 'Gemini', provider: 'gemini' },
];

export function SettingsDrawer({
  open,
  initialTab = 'routing',
  settings,
  privacyShield,
  onClose,
  onSaveSettings,
  onTestAlert,
}: SettingsDrawerProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [routingRules, setRoutingRules] = useState<RoutingRule[]>(settings.routingRules);
  const [customPaths, setCustomPaths] = useState<Partial<Record<ProviderId, string>>>(
    settings.customPaths,
  );
  const [pricing, setPricing] = useState<Record<string, ModelPricingRate>>(settings.pricing);
  const [promos, setPromos] = useState<PromoRule[]>(settings.promos);
  const [threshold, setThreshold] = useState(String(settings.warningThresholdPercent));
  const [githubHandle, setGithubHandle] = useState(settings.githubHandle);
  const [pathsInfo, setPathsInfo] = useState<LocalPathInfo[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setRoutingRules(structuredClone(settings.routingRules));
    setCustomPaths({ ...settings.customPaths });
    setPricing(structuredClone(settings.pricing));
    setPromos(structuredClone(settings.promos));
    setThreshold(String(settings.warningThresholdPercent));
    setGithubHandle(settings.githubHandle);
    fetchLocalPaths()
      .then(setPathsInfo)
      .catch(() => setPathsInfo([]));
  }, [open, initialTab, settings]);

  if (!open) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveSettings({
        routingRules,
        customPaths,
        pricing,
        promos,
        warningThresholdPercent: Math.min(99, Math.max(50, Number(threshold) || 85)),
        githubHandle: githubHandle.trim().replace(/^@/, '') || 'myofficeyura',
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const updatePrimary = (idx: number, toolLabel: string) => {
    const choice = TOOL_CHOICES.find((t) => t.label === toolLabel);
    if (!choice) return;
    setRoutingRules((prev) =>
      prev.map((rule, i) =>
        i === idx
          ? {
              ...rule,
              primaryTool: choice.label,
              primaryProvider: choice.provider,
              primarySubQuota: choice.subQuota,
            }
          : rule,
      ),
    );
  };

  const updateFallback = (ruleIdx: number, fbIdx: number, toolLabel: string) => {
    const choice = TOOL_CHOICES.find((t) => t.label === toolLabel);
    if (!choice) return;
    setRoutingRules((prev) =>
      prev.map((rule, i) => {
        if (i !== ruleIdx) return rule;
        const fallbacks = [...rule.fallbacks];
        fallbacks[fbIdx] = {
          tool: choice.label,
          provider: choice.provider,
          subQuota: choice.subQuota,
        };
        return { ...rule, fallbacks };
      }),
    );
  };

  const updatePricingField = (
    modelKey: string,
    field: keyof ModelPricingRate,
    val: string,
  ) => {
    const n = Number(val);
    setPricing((prev) => ({
      ...prev,
      [modelKey]: {
        ...prev[modelKey],
        [field]: Number.isFinite(n) && n >= 0 ? n : 0,
      },
    }));
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-[2px]">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className="relative z-10 flex h-full w-full max-w-xl flex-col border-l border-white/10 bg-[#0D0D10]"
      >
        <div className="flex items-center justify-between border-b border-white/8 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">Settings</h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              Stored locally in ~/.tokendeck/state.json
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 border-b border-white/8 px-5 py-2">
          {(
            [
              { id: 'routing', label: 'Routing Rules' },
              { id: 'paths', label: 'Local Paths' },
              { id: 'pricing', label: 'Pricing & Alerts' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                tab === t.id
                  ? 'bg-white/[0.1] text-zinc-100'
                  : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {tab === 'routing' && (
            <div className="space-y-3">
              <p className="text-xs text-zinc-500">
                Choose the primary tool and fallback order for each workflow. When a primary pool
                hits 0% or burns paid credits, tokendeck promotes the next healthy fallback.
              </p>
              {routingRules.map((rule, ruleIdx) => (
                <div
                  key={rule.taskId}
                  className="rounded-lg border border-white/8 bg-[#111114] p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-100">{rule.label}</span>
                    <span className="font-mono text-[10px] text-zinc-500">primary + 2 fallbacks</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <div>
                      <label className="text-[10px] uppercase tracking-wide text-zinc-500">
                        Primary
                      </label>
                      <select
                        value={rule.primaryTool}
                        onChange={(e) => updatePrimary(ruleIdx, e.target.value)}
                        className="mt-1 w-full rounded-md border border-white/10 bg-[#09090B] px-2 py-1.5 text-xs text-zinc-100 outline-none"
                      >
                        {TOOL_CHOICES.map((c) => (
                          <option key={c.label} value={c.label}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    {[0, 1].map((fbIdx) => (
                      <div key={fbIdx}>
                        <label className="text-[10px] uppercase tracking-wide text-zinc-500">
                          Fallback {fbIdx + 1}
                        </label>
                        <select
                          value={rule.fallbacks[fbIdx]?.tool ?? 'Gemini'}
                          onChange={(e) => updateFallback(ruleIdx, fbIdx, e.target.value)}
                          className="mt-1 w-full rounded-md border border-white/10 bg-[#09090B] px-2 py-1.5 text-xs text-zinc-200 outline-none"
                        >
                          {TOOL_CHOICES.map((c) => (
                            <option key={c.label} value={c.label}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'paths' && (
            <div className="space-y-3">
              <p className="text-xs text-zinc-500">
                All paths are resolved cross-platform via <code className="font-mono">os.homedir()</code>.
                Override any folder or point to a local JSON quota snapshot.
              </p>
              {pathsInfo.map((info) => (
                <div
                  key={info.providerId}
                  className="rounded-lg border border-white/8 bg-[#111114] p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {info.detected ? (
                        <FolderCheck className="h-4 w-4 text-[#34D399]" />
                      ) : (
                        <FolderX className="h-4 w-4 text-zinc-500" />
                      )}
                      <span className="text-xs font-semibold text-zinc-100">{info.name}</span>
                    </div>
                    <span className="font-mono text-[10px] text-zinc-400">
                      {info.detected ? `${info.filesScanned} files scanned` : 'Not detected'}
                    </span>
                  </div>

                  <p
                    className={`break-all font-mono text-[10.5px] text-zinc-500 ${
                      privacyShield ? 'privacy-blur' : 'privacy-clear'
                    }`}
                  >
                    Default: {info.defaultPaths[0]}
                  </p>

                  <input
                    type="text"
                    value={customPaths[info.providerId] ?? ''}
                    onChange={(e) =>
                      setCustomPaths((prev) => ({
                        ...prev,
                        [info.providerId]: e.target.value,
                      }))
                    }
                    placeholder="Optional custom path override"
                    className={`w-full rounded-md border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 outline-none focus:border-zinc-500 ${
                      privacyShield ? 'privacy-blur' : 'privacy-clear'
                    }`}
                  />

                  {info.note && <p className="text-[11px] text-zinc-500">{info.note}</p>}
                </div>
              ))}
            </div>
          )}

          {tab === 'pricing' && (
            <div className="space-y-5">
              {/* Alerts & Watermark */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-white/8 bg-[#111114] p-3.5">
                  <label className="text-[11px] font-medium text-zinc-300">
                    Warning Threshold (%)
                  </label>
                  <input
                    type="number"
                    min={50}
                    max={99}
                    value={threshold}
                    onChange={(e) => setThreshold(e.target.value)}
                    className="mt-1.5 w-full rounded-md border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-xs text-zinc-100 outline-none"
                  />
                  <button
                    type="button"
                    onClick={onTestAlert}
                    className="mt-2.5 inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#18181B] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/[0.08]"
                  >
                    <Bell className="h-3 w-3" />
                    <span>Send test alert</span>
                  </button>
                </div>

                <div className="rounded-lg border border-white/8 bg-[#111114] p-3.5">
                  <label className="text-[11px] font-medium text-zinc-300">
                    Share Card GitHub Handle
                  </label>
                  <input
                    type="text"
                    value={githubHandle}
                    onChange={(e) => setGithubHandle(e.target.value)}
                    placeholder="myofficeyura"
                    className="mt-1.5 w-full rounded-md border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-xs text-zinc-100 outline-none"
                  />
                  <p className="mt-2 font-mono text-[10px] text-zinc-500">
                    Footer: github.com/{githubHandle.replace(/^@/, '') || 'myofficeyura'}/tokendeck
                  </p>
                </div>
              </div>

              {/* Active Usage Promos (Date-Tracked) */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-zinc-200">
                    Active Usage Promos (Date-Tracked)
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setPromos((prev) => [
                        ...prev,
                        {
                          id: `promo-${Date.now()}`,
                          providerId: 'openai',
                          label: 'Custom 2x Promo',
                          multiplier: 2,
                          startsAt: new Date().toISOString(),
                          endsAt: new Date(Date.now() + 7 * 86400_000).toISOString(),
                          enabled: true,
                        },
                      ])
                    }
                    className="rounded-md border border-white/10 bg-[#18181B] px-2 py-1 text-[10.5px] font-medium text-zinc-200 hover:bg-white/[0.08]"
                  >
                    + Add promo
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-zinc-500">
                  Bars automatically scale while a promo is active and revert to 1x the instant it expires.
                </p>
                <div className="mt-2 space-y-2">
                  {promos.map((promo, idx) => {
                    const expired = isPromoExpired(promo);
                    return (
                      <div
                        key={promo.id}
                        className="rounded-lg border border-white/8 bg-[#111114] p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2 text-xs font-medium text-zinc-100">
                            <input
                              type="checkbox"
                              checked={promo.enabled}
                              onChange={(e) =>
                                setPromos((prev) =>
                                  prev.map((p, i) =>
                                    i === idx ? { ...p, enabled: e.target.checked } : p,
                                  ),
                                )
                              }
                              className="h-3.5 w-3.5 accent-[#34D399]"
                            />
                            <span>{promo.label}</span>
                          </label>
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                              expired
                                ? 'bg-zinc-800 text-zinc-400'
                                : promo.enabled
                                  ? 'bg-[#34D399]/10 text-[#6EE7B7]'
                                  : 'bg-zinc-800 text-zinc-400'
                            }`}
                          >
                            {expired ? 'Expired · 1x' : promo.enabled ? 'Active' : 'Paused'}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <select
                            value={promo.providerId}
                            onChange={(e) =>
                              setPromos((prev) =>
                                prev.map((p, i) =>
                                  i === idx
                                    ? { ...p, providerId: e.target.value as ProviderId }
                                    : p,
                                ),
                              )
                            }
                            className="rounded border border-white/10 bg-[#09090B] px-2 py-1 text-[11px] text-zinc-100 outline-none"
                          >
                            <option value="anthropic">Claude</option>
                            <option value="openai">OpenAI</option>
                            <option value="antigravity">Antigravity</option>
                            <option value="gemini">Gemini</option>
                          </select>
                          <input
                            type="number"
                            min={1}
                            max={10}
                            step="0.5"
                            value={promo.multiplier}
                            onChange={(e) =>
                              setPromos((prev) =>
                                prev.map((p, i) =>
                                  i === idx
                                    ? { ...p, multiplier: Math.max(1, Number(e.target.value) || 1) }
                                    : p,
                                ),
                              )
                            }
                            aria-label="Promo multiplier"
                            className="rounded border border-white/10 bg-[#09090B] px-2 py-1 font-mono text-[11px] text-zinc-100 outline-none"
                          />
                          <input
                            type="datetime-local"
                            value={isoToDatetimeLocalValue(promo.endsAt)}
                            onChange={(e) => {
                              const d = new Date(e.target.value);
                              if (Number.isNaN(d.getTime())) return;
                              setPromos((prev) =>
                                prev.map((p, i) =>
                                  i === idx ? { ...p, endsAt: d.toISOString() } : p,
                                ),
                              );
                            }}
                            aria-label="Promo end date"
                            className="rounded border border-white/10 bg-[#09090B] px-1.5 py-1 font-mono text-[10px] text-zinc-100 outline-none"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Token Rates */}
              <div>
                <h3 className="text-xs font-semibold text-zinc-200">
                  API-Equivalent Pricing Rates (USD / 1M tokens)
                </h3>
                <div className="mt-2 overflow-hidden rounded-lg border border-white/8">
                  <div className="grid grid-cols-5 bg-white/[0.03] px-3 py-2 font-mono text-[10px] text-zinc-500">
                    <span className="col-span-1">Model</span>
                    <span>Input</span>
                    <span>Output</span>
                    <span>Cache R</span>
                    <span>Cache W</span>
                  </div>
                  <div className="divide-y divide-white/6 bg-[#111114]">
                    {Object.entries(pricing).map(([key, rate]) => (
                      <div key={key} className="grid grid-cols-5 items-center gap-1.5 px-3 py-2">
                        <span className="truncate font-mono text-[10.5px] text-zinc-300">{key}</span>
                        {(['input', 'output', 'cacheRead', 'cacheWrite'] as const).map((field) => (
                          <input
                            key={field}
                            type="number"
                            min={0}
                            step="0.05"
                            value={rate[field]}
                            onChange={(e) => updatePricingField(key, field, e.target.value)}
                            className="w-full rounded border border-white/10 bg-[#09090B] px-1.5 py-1 font-mono text-[10.5px] text-zinc-100 outline-none"
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-white/8 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/10 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-white/[0.06]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="rounded-lg bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-60"
          >
            {saving ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  );
}
