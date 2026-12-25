import { useEffect, useState } from 'react';
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FolderCheck,
  FolderX,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  LocalPathInfo,
  PromoRule,
  ProviderId,
} from '../../shared/types.js';
import { isPromoExpired } from '../../shared/promos.js';
import { fetchLocalPaths } from '../lib/api.js';
import { isoToDatetimeLocalValue } from '../lib/format.js';

export type SettingsPage = 'menu' | 'promos' | 'alerts' | 'paths' | 'share';

interface SettingsDrawerProps {
  open: boolean;
  mode: 'live' | 'demo';
  settings: AppSettings;
  privacyShield: boolean;
  onClose: () => void;
  onToggleDemo: () => void;
  onTogglePrivacy: () => void;
  onSaveSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onTestAlert: () => void;
}

function ToggleSwitch({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
        checked ? 'bg-[#34D399]' : 'bg-zinc-700'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-[#09090B] transition-transform ${
          checked ? 'translate-x-[18px]' : 'translate-x-[3px]'
        }`}
      />
    </button>
  );
}

export function SettingsDrawer({
  open,
  mode,
  settings,
  privacyShield,
  onClose,
  onToggleDemo,
  onTogglePrivacy,
  onSaveSettings,
  onTestAlert,
}: SettingsDrawerProps) {
  const [page, setPage] = useState<SettingsPage>('menu');
  const [promos, setPromos] = useState<PromoRule[]>(settings.promos);
  const [customPaths, setCustomPaths] = useState<Partial<Record<ProviderId, string>>>(
    settings.customPaths,
  );
  const [alertsEnabled, setAlertsEnabled] = useState(settings.alertsEnabled);
  const [threshold, setThreshold] = useState(String(settings.warningThresholdPercent));
  const [githubHandle, setGithubHandle] = useState(settings.githubHandle);
  const [pathsInfo, setPathsInfo] = useState<LocalPathInfo[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPage('menu');
    setPromos(structuredClone(settings.promos));
    setCustomPaths({ ...settings.customPaths });
    setAlertsEnabled(settings.alertsEnabled);
    setThreshold(String(settings.warningThresholdPercent));
    setGithubHandle(settings.githubHandle);
    fetchLocalPaths()
      .then(setPathsInfo)
      .catch(() => setPathsInfo([]));
  }, [open, settings]);

  if (!open) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveSettings({
        promos,
        customPaths,
        alertsEnabled,
        warningThresholdPercent: Math.min(99, Math.max(50, Number(threshold) || 85)),
        githubHandle: githubHandle.trim().replace(/^@/, '') || 'myofficeyura',
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const pageTitle =
    page === 'promos'
      ? 'Usage Promos'
      : page === 'alerts'
        ? 'Alerts'
        : page === 'paths'
          ? 'Local Paths'
          : page === 'share'
            ? 'Share Card'
            : 'Settings';

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-[2px]">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-white/10 bg-[#0D0D10]"
      >
        <div className="flex items-center justify-between border-b border-white/8 px-4 py-3.5">
          <div className="flex items-center gap-1.5">
            {page !== 'menu' && (
              <button
                type="button"
                onClick={() => setPage('menu')}
                className="inline-flex items-center gap-0.5 rounded-lg px-1.5 py-1 text-xs text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
              >
                <ChevronLeft className="h-4 w-4" />
                <span>Settings</span>
              </button>
            )}
            <h2 className="px-1 text-sm font-semibold text-zinc-100">{pageTitle}</h2>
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

        <div className="flex-1 overflow-y-auto px-4 py-4">
          {page === 'menu' && (
            <div className="view-slide-back space-y-3.5">
              {/* Quick Toggles: Privacy Shield & Demo Mode */}
              <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#111114] divide-y divide-white/8">
                <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                  <div className="flex items-center gap-3">
                    {privacyShield ? (
                      <EyeOff className="h-4 w-4 text-[#FBBF24]" />
                    ) : (
                      <Eye className="h-4 w-4 text-zinc-300" />
                    )}
                    <div>
                      <p className="text-sm font-medium text-zinc-100">Privacy Shield</p>
                      <p className="text-xs text-zinc-500">Blur dollar balances &amp; local paths</p>
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={privacyShield}
                    onChange={onTogglePrivacy}
                    label="Toggle Privacy Shield"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                  <div className="flex items-center gap-3">
                    <Sparkles
                      className={`h-4 w-4 ${mode === 'demo' ? 'text-[#34D399]' : 'text-zinc-300'}`}
                    />
                    <div>
                      <p className="text-sm font-medium text-zinc-100">Demo Mode</p>
                      <p className="text-xs text-zinc-500">Preview with sample quota data</p>
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={mode === 'demo'}
                    onChange={onToggleDemo}
                    label="Toggle Demo Mode"
                  />
                </div>
              </div>

              {/* Drill-down Settings Menu */}
              <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#111114] divide-y divide-white/8">
                <button
                  type="button"
                  onClick={() => setPage('promos')}
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left hover:bg-white/[0.04]"
                >
                  <div className="flex items-center gap-3">
                    <Sparkles className="h-4 w-4 text-[#34D399]" />
                    <div>
                      <p className="text-sm font-medium text-zinc-100">Usage Promos</p>
                      <p className="text-xs text-zinc-500">2x holiday dates &amp; multipliers</p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-600" />
                </button>

                <button
                  type="button"
                  onClick={() => setPage('alerts')}
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left hover:bg-white/[0.04]"
                >
                  <div className="flex items-center gap-3">
                    <Bell className="h-4 w-4 text-zinc-300" />
                    <div>
                      <p className="text-sm font-medium text-zinc-100">Alerts</p>
                      <p className="text-xs text-zinc-500">Low quota &amp; reset notifications</p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-600" />
                </button>

                <button
                  type="button"
                  onClick={() => setPage('paths')}
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left hover:bg-white/[0.04]"
                >
                  <div className="flex items-center gap-3">
                    <FolderCheck className="h-4 w-4 text-zinc-300" />
                    <div>
                      <p className="text-sm font-medium text-zinc-100">Local Paths</p>
                      <p className="text-xs text-zinc-500">Inspect or override folders</p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-600" />
                </button>

                <button
                  type="button"
                  onClick={() => setPage('share')}
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left hover:bg-white/[0.04]"
                >
                  <div className="flex items-center gap-3">
                    <Share2 className="h-4 w-4 text-zinc-300" />
                    <div>
                      <p className="text-sm font-medium text-zinc-100">Share Card</p>
                      <p className="text-xs text-zinc-500">GitHub watermark handle</p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-600" />
                </button>
              </div>
            </div>
          )}

          {page === 'promos' && (
            <div className="view-slide-in space-y-3">
              <p className="text-xs text-zinc-500">
                Date-tracked promotions automatically expire and revert to 1x.
              </p>
              {promos.map((promo, idx) => {
                const expired = isPromoExpired(promo);
                return (
                  <div
                    key={promo.id}
                    className="rounded-xl border border-white/10 bg-[#111114] p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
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
                      <span className="font-mono text-[10px] text-[#6EE7B7]">
                        {expired ? 'Expired' : promo.enabled ? 'Active' : 'Off'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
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
                        className="rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-xs text-zinc-100 outline-none"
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
                        className="rounded-lg border border-white/10 bg-[#09090B] px-2 py-1.5 font-mono text-[10.5px] text-zinc-100 outline-none"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {page === 'alerts' && (
            <div className="view-slide-in space-y-4">
              <label className="flex items-center justify-between rounded-xl border border-white/10 bg-[#111114] px-4 py-3">
                <span className="text-sm text-zinc-100">Browser Notifications</span>
                <input
                  type="checkbox"
                  checked={alertsEnabled}
                  onChange={(e) => setAlertsEnabled(e.target.checked)}
                  className="h-4 w-4 accent-[#34D399]"
                />
              </label>

              <div className="rounded-xl border border-white/10 bg-[#111114] p-4 space-y-2">
                <label className="text-xs text-zinc-400">Warn when used % reaches</label>
                <input
                  type="number"
                  min={50}
                  max={99}
                  value={threshold}
                  onChange={(e) => setThreshold(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono text-xs text-zinc-100 outline-none"
                />
                <button
                  type="button"
                  onClick={onTestAlert}
                  className="mt-1 rounded-lg border border-white/10 bg-[#18181B] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.08]"
                >
                  Send test alert
                </button>
              </div>
            </div>
          )}

          {page === 'paths' && (
            <div className="view-slide-in space-y-3">
              {pathsInfo.map((info) => (
                <div
                  key={info.providerId}
                  className="rounded-xl border border-white/10 bg-[#111114] p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {info.detected ? (
                        <FolderCheck className="h-4 w-4 text-[#34D399]" />
                      ) : (
                        <FolderX className="h-4 w-4 text-zinc-500" />
                      )}
                      <span className="text-xs font-semibold text-zinc-100">{info.name}</span>
                    </div>
                    <span className="font-mono text-[10px] text-zinc-400">
                      {info.detected ? `${info.filesScanned} items` : 'Not found'}
                    </span>
                  </div>
                  <input
                    type="text"
                    value={customPaths[info.providerId] ?? ''}
                    onChange={(e) =>
                      setCustomPaths((prev) => ({
                        ...prev,
                        [info.providerId]: e.target.value,
                      }))
                    }
                    placeholder={info.defaultPaths[0]}
                    className={`w-full rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 outline-none ${
                      privacyShield ? 'privacy-blur' : 'privacy-clear'
                    }`}
                  />
                </div>
              ))}
            </div>
          )}

          {page === 'share' && (
            <div className="view-slide-in rounded-xl border border-white/10 bg-[#111114] p-4 space-y-2">
              <label className="text-xs text-zinc-400">GitHub Handle Watermark</label>
              <input
                type="text"
                value={githubHandle}
                onChange={(e) => setGithubHandle(e.target.value)}
                placeholder="myofficeyura"
                className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono text-xs text-zinc-100 outline-none"
              />
              <p className="font-mono text-[10.5px] text-zinc-500">
                github.com/{githubHandle.replace(/^@/, '') || 'myofficeyura'}/tokendeck
              </p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-white/8 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/10 px-3.5 py-2 text-xs text-zinc-300 hover:bg-white/[0.06]"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="rounded-lg bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-60"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
