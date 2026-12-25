import { useEffect, useState } from 'react';
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  Eye,
  EyeOff,
  FolderCheck,
  FolderX,
  Moon,
  RefreshCw,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  DashboardResponse,
  LocalPathInfo,
  ProviderId,
  UpdateCheckResult,
} from '../../shared/types.js';
import { checkUpdateApi, fetchLocalPaths } from '../lib/api.js';
import { playQuotaChime } from '../lib/sound.js';

export type SettingsPage = 'menu' | 'alerts' | 'paths' | 'data';

interface SettingsDrawerProps {
  open: boolean;
  mode: 'live' | 'demo';
  data: DashboardResponse;
  settings: AppSettings;
  privacyShield: boolean;
  oledDim: boolean;
  onClose: () => void;
  onToggleDemo: () => void;
  onTogglePrivacy: () => void;
  onToggleOledDim: () => void;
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

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

export function SettingsDrawer({
  open,
  mode,
  data,
  settings,
  privacyShield,
  oledDim,
  onClose,
  onToggleDemo,
  onTogglePrivacy,
  onToggleOledDim,
  onSaveSettings,
  onTestAlert,
}: SettingsDrawerProps) {
  const [page, setPage] = useState<SettingsPage>('menu');
  const [customPaths, setCustomPaths] = useState<Partial<Record<ProviderId, string>>>(
    settings.customPaths,
  );
  const [alertsEnabled, setAlertsEnabled] = useState(settings.alertsEnabled);
  const [soundEnabled, setSoundEnabled] = useState(settings.soundEnabled);
  const [threshold, setThreshold] = useState(String(settings.warningThresholdPercent));
  const [pathsInfo, setPathsInfo] = useState<LocalPathInfo[]>([]);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPage('menu');
    setCustomPaths({ ...settings.customPaths });
    setAlertsEnabled(settings.alertsEnabled);
    setSoundEnabled(settings.soundEnabled);
    setThreshold(String(settings.warningThresholdPercent));
    setUpdateResult(null);
    fetchLocalPaths()
      .then(setPathsInfo)
      .catch(() => setPathsInfo([]));
  }, [open, settings]);

  if (!open) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveSettings({
        customPaths,
        alertsEnabled,
        soundEnabled,
        warningThresholdPercent: Math.min(99, Math.max(50, Number(threshold) || 85)),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      providers: data.providers.map((p) => ({
        id: p.id,
        name: p.name,
        tokensLifetime: p.tokensLifetime,
        sessionCountLifetime: p.sessionCountLifetime,
        dailyHistory: p.dailyHistory,
      })),
    };
    downloadFile(
      `tokendeck-backup-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(payload, null, 2),
      'application/json',
    );
  };

  const handleExportCsv = () => {
    const rows = ['provider,date,tokens,sessions'];
    for (const p of data.providers) {
      for (const d of p.dailyHistory) {
        rows.push(`${p.id},${d.date},${d.tokens},${d.sessions}`);
      }
    }
    downloadFile(
      `tokendeck-history-${new Date().toISOString().slice(0, 10)}.csv`,
      rows.join('\n'),
      'text/csv',
    );
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const res = await checkUpdateApi();
      setUpdateResult(res);
    } catch {
      setUpdateResult({
        currentVersion: '2.7.0',
        latestVersion: null,
        updateAvailable: false,
        repoUrl: 'https://github.com/myofficeyura/tokendeck',
        error: 'Update check is available from the host computer only.',
      });
    } finally {
      setCheckingUpdate(false);
    }
  };

  const pageTitle =
    page === 'alerts'
      ? 'Alerts'
      : page === 'paths'
        ? 'Local Paths'
        : page === 'data'
          ? 'Data & Updates'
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
              {/* Quick Toggles */}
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
                      <p className="text-xs text-zinc-500">Blur balances &amp; local paths</p>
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
                    <Moon className={`h-4 w-4 ${oledDim ? 'text-[#34D399]' : 'text-zinc-300'}`} />
                    <div>
                      <p className="text-sm font-medium text-zinc-100">OLED Dim Mode</p>
                      <p className="text-xs text-zinc-500">Pure black for overnight desk phones</p>
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={oledDim}
                    onChange={onToggleOledDim}
                    label="Toggle OLED Dim Mode"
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

              {/* Drill-down Menu */}
              <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#111114] divide-y divide-white/8">
                <button
                  type="button"
                  onClick={() => setPage('alerts')}
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left hover:bg-white/[0.04]"
                >
                  <div className="flex items-center gap-3">
                    <Bell className="h-4 w-4 text-zinc-300" />
                    <div>
                      <p className="text-sm font-medium text-zinc-100">Alerts</p>
                      <p className="text-xs text-zinc-500">Notifications &amp; sound chime</p>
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
                  onClick={() => setPage('data')}
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left hover:bg-white/[0.04]"
                >
                  <div className="flex items-center gap-3">
                    <Database className="h-4 w-4 text-zinc-300" />
                    <div>
                      <p className="text-sm font-medium text-zinc-100">Data &amp; Updates</p>
                      <p className="text-xs text-zinc-500">Backup CSV/JSON &amp; check version</p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-600" />
                </button>
              </div>
            </div>
          )}

          {page === 'alerts' && (
            <div className="view-slide-in space-y-3">
              <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#111114] divide-y divide-white/8">
                <label className="flex items-center justify-between px-4 py-3.5">
                  <span className="text-sm text-zinc-100">Browser Notifications</span>
                  <input
                    type="checkbox"
                    checked={alertsEnabled}
                    onChange={(e) => setAlertsEnabled(e.target.checked)}
                    className="h-4 w-4 accent-[#34D399]"
                  />
                </label>

                <label className="flex items-center justify-between px-4 py-3.5">
                  <div className="flex items-center gap-2.5">
                    <Volume2 className="h-4 w-4 text-zinc-400" />
                    <span className="text-sm text-zinc-100">Sound Chime</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={soundEnabled}
                    onChange={(e) => setSoundEnabled(e.target.checked)}
                    className="h-4 w-4 accent-[#34D399]"
                  />
                </label>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#111114] p-4 space-y-2.5">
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
                  onClick={() => {
                    if (soundEnabled) playQuotaChime('reset');
                    onTestAlert();
                  }}
                  className="rounded-lg border border-white/10 bg-[#18181B] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.08]"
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

          {page === 'data' && (
            <div className="view-slide-in space-y-3.5">
              <div className="rounded-2xl border border-white/10 bg-[#111114] p-4 space-y-3">
                <p className="text-xs font-semibold text-zinc-200">Export Backup</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#09090B] py-2.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.06]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#09090B] py-2.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.06]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export JSON</span>
                  </button>
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#111114] p-4 space-y-3">
                <p className="text-xs font-semibold text-zinc-200">Updates</p>
                <button
                  type="button"
                  disabled={checkingUpdate}
                  onClick={handleCheckUpdate}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-zinc-100 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                  <span>{checkingUpdate ? 'Checking…' : 'Check for Updates'}</span>
                </button>
                {updateResult && (
                  <p
                    className={`rounded-xl border px-3 py-2 font-mono text-[11px] ${
                      updateResult.updateAvailable
                        ? 'border-[#34D399]/30 bg-[#34D399]/10 text-[#6EE7B7]'
                        : updateResult.error
                          ? 'border-[#FBBF24]/30 bg-[#FBBF24]/10 text-[#FDE68A]'
                          : 'border-white/10 bg-[#09090B] text-zinc-300'
                    }`}
                  >
                    {updateResult.updateAvailable
                      ? `Update available: v${updateResult.currentVersion} → v${updateResult.latestVersion}`
                      : updateResult.error
                        ? updateResult.error
                        : `Up to date (v${updateResult.currentVersion})`}
                  </p>
                )}
              </div>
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
