import { useEffect, useState, type ReactNode } from 'react';
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Coins,
  Database,
  Download,
  Eye,
  EyeOff,
  FolderCheck,
  FolderX,
  Moon,
  Palette,
  RefreshCw,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  DashboardResponse,
  LocalPathInfo,
  UpdateCheckResult,
} from '../../shared/types.js';
import { checkForUpdate, fetchLocalPaths, installUpdate } from '../lib/api.js';
import { playQuotaChime } from '../lib/sound.js';
import { useDialogFocus } from '../lib/useDialogFocus.js';
import { BarMeter, GaugeMeter, type MeterStyle } from './Meters.tsx';

const PAGE_TITLES = {
  menu: 'Settings',
  appearance: 'Appearance',
  alerts: 'Alerts',
  paths: 'Local Paths',
  data: 'Data & Updates',
};

const MENU_ROWS = [
  { page: 'appearance', icon: Palette, hint: 'Tokenmeter or bars, token totals, OLED dim' },
  { page: 'alerts', icon: Bell, hint: 'Notifications & sound chime' },
  { page: 'paths', icon: FolderCheck, hint: 'Inspect or override folders' },
  { page: 'data', icon: Database, hint: 'Backup CSV/JSON & check version' },
] as const;

const METER_STYLES = [
  { id: 'gauge', name: 'Tokenmeter', Meter: GaugeMeter, size: 'h-20 w-full' },
  { id: 'bars', name: 'Bold bars', Meter: BarMeter, size: 'h-8 w-full' },
] as const;

interface SettingsDrawerProps {
  data: DashboardResponse;
  meterStyle: MeterStyle;
  showTokens: boolean;
  oledDim: boolean;
  onClose: () => void;
  onToggleDemo: () => void;
  onTogglePrivacy: () => void;
  onMeterStyleChange: (style: MeterStyle) => void;
  onToggleTokens: () => void;
  onToggleOledDim: () => void;
  /** Resolves to whether the save worked */
  onSaveSettings: (patch: Partial<AppSettings>) => Promise<boolean>;
  onTestAlert: () => void;
}

function ToggleRow({
  icon,
  title,
  hint,
  checked,
  onChange,
}: {
  icon: ReactNode;
  title: string;
  hint: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3.5">
      <div className="flex items-center gap-3">
        {icon}
        <div>
          <p className="text-sm font-medium text-zinc-100">{title}</p>
          <p className="text-xs text-zinc-500">{hint}</p>
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={`Toggle ${title}`}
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
    </div>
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

async function askNotificationPermission() {
  if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
    await Notification.requestPermission();
  }
}

export function SettingsDrawer({
  data,
  meterStyle,
  showTokens,
  oledDim,
  onClose,
  onToggleDemo,
  onTogglePrivacy,
  onMeterStyleChange,
  onToggleTokens,
  onToggleOledDim,
  onSaveSettings,
  onTestAlert,
}: SettingsDrawerProps) {
  const { mode, settings } = data;
  const { privacyShield } = settings;
  const [page, setPage] = useState<keyof typeof PAGE_TITLES>('menu');
  const [customPaths, setCustomPaths] = useState(settings.customPaths);
  const [alertsEnabled, setAlertsEnabled] = useState(settings.alertsEnabled);
  const [soundEnabled, setSoundEnabled] = useState(settings.soundEnabled);
  const [threshold, setThreshold] = useState(String(settings.warningThresholdPercent));
  const [pathsInfo, setPathsInfo] = useState<LocalPathInfo[]>([]);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<Partial<UpdateCheckResult> | null>(null);
  const [updating, setUpdating] = useState(false);
  const [saving, setSaving] = useState(false);
  const dialogRef = useDialogFocus();

  useEffect(() => {
    fetchLocalPaths().then(setPathsInfo, () => {});
  }, []);

  // Everything outside these fields applies at once and needs no Save
  const hasChanges =
    alertsEnabled !== settings.alertsEnabled ||
    soundEnabled !== settings.soundEnabled ||
    threshold !== String(settings.warningThresholdPercent) ||
    pathsInfo.some(
      ({ providerId: id }) => (customPaths[id] ?? '') !== (settings.customPaths[id] ?? ''),
    );

  const handleSave = async () => {
    setSaving(true);
    const saved = await onSaveSettings({
      customPaths,
      alertsEnabled,
      soundEnabled,
      warningThresholdPercent: Math.min(99, Math.max(50, Number(threshold) || 85)),
    });
    setSaving(false);
    if (saved) onClose();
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
      setUpdateResult(await checkForUpdate());
    } catch (err) {
      setUpdateResult({ error: (err as Error).message });
    }
    setCheckingUpdate(false);
  };

  const handleInstallUpdate = async () => {
    setUpdating(true);
    setUpdateResult({ ...updateResult, error: undefined });
    try {
      await installUpdate(updateResult!.currentVersion!);
      location.reload();
    } catch (err) {
      setUpdateResult({ ...updateResult, error: (err as Error).message });
      setUpdating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-[2px]">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        tabIndex={-1}
        className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-white/10 bg-[#0D0D10] outline-none"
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
            <h2 className="px-1 text-sm font-semibold text-zinc-100">{PAGE_TITLES[page]}</h2>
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
              <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#111114] divide-y divide-white/8">
                <ToggleRow
                  icon={
                    privacyShield ? (
                      <EyeOff className="h-4 w-4 text-[#FBBF24]" />
                    ) : (
                      <Eye className="h-4 w-4 text-zinc-300" />
                    )
                  }
                  title="Privacy Shield"
                  hint="Blur balances & local paths"
                  checked={privacyShield}
                  onChange={onTogglePrivacy}
                />
                <ToggleRow
                  icon={<Sparkles className={`h-4 w-4 ${mode === 'demo' ? 'text-[#34D399]' : 'text-zinc-300'}`} />}
                  title="Demo Mode"
                  hint="Preview with sample quota data"
                  checked={mode === 'demo'}
                  onChange={onToggleDemo}
                />
              </div>

              <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#111114] divide-y divide-white/8">
                {MENU_ROWS.map(({ page: target, icon: Icon, hint }) => (
                  <button
                    key={target}
                    type="button"
                    onClick={() => setPage(target)}
                    className="flex w-full items-center justify-between px-4 py-3.5 text-left hover:bg-white/[0.04]"
                  >
                    <div className="flex items-center gap-3">
                      <Icon className="h-4 w-4 text-zinc-300" />
                      <div>
                        <p className="text-sm font-medium text-zinc-100">{PAGE_TITLES[target]}</p>
                        <p className="text-xs text-zinc-500">{hint}</p>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-zinc-600" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {page === 'appearance' && (
            <div className="view-slide-in space-y-3.5">
              <fieldset className="rounded-2xl border border-white/10 bg-[#111114] p-4">
                <legend className="sr-only">Usage display</legend>
                <p className="text-sm font-medium text-zinc-100" aria-hidden="true">
                  Usage display
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  {METER_STYLES.map(({ id, name, Meter, size }) => (
                    <label
                      key={id}
                      className="flex cursor-pointer flex-col rounded-xl border border-white/10 bg-[#0B0B0E] p-3 hover:border-white/25 has-checked:border-[#34D399] has-focus-visible:ring-2 has-focus-visible:ring-zinc-300"
                    >
                      <span className="flex h-20 items-center" aria-hidden="true">
                        <Meter usedPercent={40} timePercent={65} speed={1.2} paceColor="healthy" className={size} />
                      </span>
                      <span className="mt-2.5 flex items-center gap-2 text-xs font-medium text-zinc-100">
                        <input
                          type="radio"
                          name="meter-style"
                          checked={meterStyle === id}
                          onChange={() => onMeterStyleChange(id)}
                          className="h-3.5 w-3.5 accent-[#34D399] outline-none"
                        />
                        {name}
                      </span>
                    </label>
                  ))}
                </div>
                <ul className="mt-3 space-y-1.5 text-xs leading-relaxed text-zinc-400">
                  <li>
                    <span className="text-zinc-100">Color</span> is how much you have used.
                  </li>
                  <li>
                    <span className="text-zinc-100">White mark</span> is how much of the time has passed.
                  </li>
                  <li>
                    <span className="text-zinc-100">{meterStyle === 'gauge' ? 'Needle' : 'Light part'}</span>{' '}
                    {meterStyle === 'gauge'
                      ? 'is your speed. Straight up (1×) uses up the limit right at the reset, further right is too fast.'
                      : 'is your speed: where you end up at the reset if you keep going like this.'}
                  </li>
                </ul>
                <p className="mt-2 text-xs leading-relaxed text-zinc-500">
                  Speed covers the last 10 minutes for 5-hour limits and the last 24 hours for weekly ones.
                </p>
              </fieldset>

              <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#111114] divide-y divide-white/8">
                <ToggleRow
                  icon={<Coins className={`h-4 w-4 ${showTokens ? 'text-[#34D399]' : 'text-zinc-300'}`} />}
                  title="Show Token Usage"
                  hint="Total tokens & sessions on each card"
                  checked={showTokens}
                  onChange={onToggleTokens}
                />
                <ToggleRow
                  icon={<Moon className={`h-4 w-4 ${oledDim ? 'text-[#34D399]' : 'text-zinc-300'}`} />}
                  title="OLED Dim Mode"
                  hint="Pure black for overnight desk phones"
                  checked={oledDim}
                  onChange={onToggleOledDim}
                />
              </div>
            </div>
          )}

          {page === 'alerts' && (
            <div className="view-slide-in space-y-3">
              <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#111114] divide-y divide-white/8">
                <label className="flex items-center justify-between px-4 py-3.5">
                  <div>
                    <p className="text-sm text-zinc-100">Browser Notifications</p>
                    <p className="text-xs text-zinc-500">When a limit is low, running out too fast, or reset</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={alertsEnabled}
                    onChange={(e) => {
                      setAlertsEnabled(e.target.checked);
                      if (e.target.checked) void askNotificationPermission();
                    }}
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
                  onClick={async () => {
                    await askNotificationPermission();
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
                  disabled={checkingUpdate || updating}
                  onClick={handleCheckUpdate}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-zinc-100 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                  <span>{checkingUpdate ? 'Checking…' : 'Check for Updates'}</span>
                </button>
                {updateResult && (
                  <p
                    role="status"
                    className={`rounded-xl border px-3 py-2 font-mono text-[11px] break-words ${
                      updateResult.error
                        ? 'border-[#FBBF24]/30 bg-[#FBBF24]/10 text-[#FDE68A]'
                        : updateResult.updateAvailable
                          ? 'border-[#34D399]/30 bg-[#34D399]/10 text-[#6EE7B7]'
                          : 'border-white/10 bg-[#09090B] text-zinc-300'
                    }`}
                  >
                    {updateResult.error
                      ? updateResult.error
                      : updateResult.updateAvailable
                        ? `Update available: v${updateResult.currentVersion} → v${updateResult.latestVersion}`
                        : `Up to date (v${updateResult.currentVersion})`}
                  </p>
                )}
                {updateResult?.updateAvailable && (
                  <button
                    type="button"
                    disabled={updating}
                    onClick={handleInstallUpdate}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#34D399] py-2.5 text-xs font-semibold text-[#09090B] hover:bg-[#6EE7B7] disabled:opacity-60"
                  >
                    <Download className={`h-3.5 w-3.5 ${updating ? 'animate-pulse' : ''}`} />
                    <span>
                      {updating
                        ? 'Downloading, restarts by itself…'
                        : `Download v${updateResult.latestVersion} & Restart`}
                    </span>
                  </button>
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
          {hasChanges && (
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="rounded-lg bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
