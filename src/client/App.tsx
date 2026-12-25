import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AppSettings,
  DashboardResponse,
  DisplayMode,
  HealthStatus,
  ProviderId,
  ProviderManualState,
  ProviderView,
} from '../shared/types.js';
import {
  fetchDashboard,
  installClaudeHookApi,
  rescanProviders,
  saveManualSync,
  saveSettings,
} from './lib/api.js';
import { Header } from './components/Header.tsx';
import { SummaryStrip } from './components/SummaryStrip.tsx';
import { RoutingBar } from './components/RoutingBar.tsx';
import { ProviderCard } from './components/ProviderCard.tsx';
import { UsageHeatmap } from './components/UsageHeatmap.tsx';
import { SimpleDashboard } from './components/SimpleDashboard.tsx';
import { ManualSyncDrawer } from './components/ManualSyncDrawer.tsx';
import { SettingsDrawer, type SettingsTab } from './components/SettingsDrawer.tsx';
import { CommandPalette } from './components/CommandPalette.tsx';
import { ExportCardModal } from './components/ExportCardModal.tsx';

interface ToastMessage {
  id: number;
  title: string;
  body: string;
  tone: 'info' | 'warning' | 'healthy';
}

export default function App() {
  const initialDemo =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('demo') === 'true';

  const [demoMode, setDemoMode] = useState(initialDemo);
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [installingHook, setInstallingHook] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [syncTarget, setSyncTarget] = useState<ProviderView | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('routing');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const prevStatusRef = useRef<Record<string, HealthStatus>>({});
  const toastIdRef = useRef(1);

  const pushToast = useCallback(
    (title: string, body: string, tone: ToastMessage['tone'] = 'info') => {
      const id = toastIdRef.current++;
      setToasts((prev) => [...prev.slice(-2), { id, title, body, tone }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    [],
  );

  const notifyUser = useCallback(
    (title: string, body: string, tone: ToastMessage['tone']) => {
      pushToast(title, body, tone);
      if (
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted' &&
        document.visibilityState === 'hidden'
      ) {
        try {
          new Notification(title, { body });
        } catch {
          // Ignore notification errors in restricted contexts
        }
      }
    },
    [pushToast],
  );

  const load = useCallback(async (demo: boolean, refresh = false) => {
    try {
      const res = await fetchDashboard({ demo, refresh });
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach local tokendeck server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(demoMode);
  }, [demoMode, load]);

  // 1-second live clock for countdown timers
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Poll local logs every 30s in live mode
  useEffect(() => {
    if (demoMode) return;
    const poll = setInterval(() => {
      load(false, false);
    }, 30_000);
    return () => clearInterval(poll);
  }, [demoMode, load]);

  // Cmd/Ctrl + K global shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Alert watcher: fires on crossing 85% threshold or when a depleted pool resets to healthy
  useEffect(() => {
    if (!data || !data.settings.alertsEnabled) return;
    const prev = prevStatusRef.current;
    for (const p of data.providers) {
      const oldStatus = prev[p.id];
      if (oldStatus && oldStatus !== p.status) {
        if (
          (p.status === 'warning' || p.status === 'credits' || p.status === 'depleted') &&
          oldStatus === 'healthy'
        ) {
          notifyUser(
            `${p.name} quota alert`,
            p.credits.usingCredits
              ? 'Subscription cap reached — now burning Extra Credits.'
              : `Crossed ${data.settings.warningThresholdPercent}% warning threshold.`,
            'warning',
          );
        } else if (
          p.status === 'healthy' &&
          (oldStatus === 'depleted' || oldStatus === 'credits')
        ) {
          notifyUser(`${p.name} pool reset`, 'Rolling 5-hour window is ready again.', 'healthy');
        }
      }
      prev[p.id] = p.status;
    }
  }, [data, notifyUser]);

  const handleSaveSettings = async (patch: Partial<AppSettings>) => {
    const updated = await saveSettings(patch, demoMode);
    setData(updated);
  };

  const handleDisplayMode = (mode: DisplayMode) => {
    handleSaveSettings({ displayMode: mode });
  };

  const handleToggleDetailed = () => {
    if (!data) return;
    handleSaveSettings({ detailedMode: !data.settings.detailedMode });
  };

  const handleQuickPercent = async (providerId: ProviderId, usedPercent: number) => {
    const resetsAt =
      usedPercent === 0 ? null : new Date(Date.now() + 3 * 3600_000).toISOString();
    const result = await saveManualSync(providerId, {
      fiveHourUsedPercent: usedPercent,
      fiveHourResetsAt: resetsAt,
      ...(usedPercent < 100 ? { usingCreditsOverride: false } : {}),
    });
    if (demoMode) setDemoMode(false);
    setData(result.dashboard);
    pushToast('Updated', `${providerId} set to ${usedPercent}% used.`, 'healthy');
  };

  const handleTogglePrivacy = () => {
    if (!data) return;
    handleSaveSettings({ privacyShield: !data.settings.privacyShield });
  };

  const handleToggleAlerts = async () => {
    if (!data) return;
    const next = !data.settings.alertsEnabled;
    if (next && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch {
        // Proceed with in-app toast fallback
      }
    }
    await handleSaveSettings({ alertsEnabled: next });
    pushToast(
      next ? 'Alerts enabled' : 'Alerts paused',
      next
        ? `Watching ${data.settings.warningThresholdPercent}% warning & 5h pool resets.`
        : 'Browser notifications turned off.',
      'info',
    );
  };

  const handleRescan = async () => {
    setIsScanning(true);
    try {
      const updated = await rescanProviders(demoMode);
      setData(updated);
      pushToast('Local logs rescanned', 'Updated from official local sources.', 'healthy');
    } finally {
      setIsScanning(false);
    }
  };

  const handleInstallClaudeHook = async () => {
    setInstallingHook(true);
    try {
      const res = await installClaudeHookApi();
      setDemoMode(false);
      setData(res.dashboard);
      pushToast('Claude Code hook linked', 'Exact % syncs on your next Claude Code prompt.', 'healthy');
    } catch (err) {
      pushToast(
        'Hook install failed',
        err instanceof Error ? err.message : 'Unable to update ~/.claude/settings.json',
        'warning',
      );
    } finally {
      setInstallingHook(false);
    }
  };

  const handleManualSave = async (
    providerId: ProviderId,
    manual: ProviderManualState,
    customPath: string | null,
  ) => {
    if (data && (data.settings.customPaths[providerId] ?? null) !== customPath) {
      await saveSettings(
        {
          customPaths: {
            ...data.settings.customPaths,
            [providerId]: customPath ?? '',
          },
        },
        false,
      );
    }
    const result = await saveManualSync(providerId, manual);
    if (demoMode) {
      setDemoMode(false);
    }
    setData(result.dashboard);
    pushToast('Quota synced', `Saved locally for ${providerId}.`, 'healthy');
  };

  const openSettings = (tab: SettingsTab) => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  };

  const toggleDemo = () => {
    setDemoMode((prev) => {
      const next = !prev;
      const url = new URL(window.location.href);
      if (next) url.searchParams.set('demo', 'true');
      else url.searchParams.delete('demo');
      window.history.replaceState({}, '', url.toString());
      return next;
    });
  };

  if (loading && !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090B] text-zinc-400">
        <div className="flex items-center gap-2.5 font-mono text-xs">
          <span className="h-2 w-2 animate-pulse rounded-sm bg-[#34D399]" />
          <span>Scanning local AI logs…</span>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090B] px-4">
        <div className="max-w-md rounded-xl border border-white/10 bg-[#111114] p-6 text-center">
          <p className="text-sm font-semibold text-zinc-100">Unable to load tokendeck</p>
          <p className="mt-2 text-xs text-zinc-400">{error ?? 'Local API did not respond.'}</p>
          <button
            type="button"
            onClick={() => load(demoMode, true)}
            className="mt-4 rounded-lg bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090B] text-[#FAFAFA]">
      <Header
        mode={data.mode}
        detailedMode={data.settings.detailedMode}
        displayMode={data.settings.displayMode}
        privacyShield={data.settings.privacyShield}
        alertsEnabled={data.settings.alertsEnabled}
        isScanning={isScanning}
        onToggleDetailed={handleToggleDetailed}
        onDisplayModeChange={handleDisplayMode}
        onToggleDemo={toggleDemo}
        onTogglePrivacy={handleTogglePrivacy}
        onToggleAlerts={handleToggleAlerts}
        onRescan={handleRescan}
        onOpenShare={() => setShareOpen(true)}
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenSettings={() => openSettings('routing')}
      />

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
        {data.settings.detailedMode ? (
          <>
            {/* Top Summary Strip */}
            <SummaryStrip summary={data.summary} privacyShield={data.settings.privacyShield} />

            {/* Smart Tool Routing */}
            <RoutingBar
              routing={data.routing}
              nowMs={nowMs}
              onEditRules={() => openSettings('routing')}
            />

            {/* 3-Column Unified Provider Cards */}
            <section aria-label="AI coding agent quota pools">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Coding Agent Pools
                </h2>
                <span className="font-mono text-[10.5px] text-zinc-500">
                  {data.mode === 'demo'
                    ? 'Showcase data · toggle Demo off for live sync'
                    : 'Claude Code · Codex · Antigravity — refreshes every 30s'}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                {data.providers.map((provider) => (
                  <ProviderCard
                    key={provider.id}
                    provider={provider}
                    globalDisplayMode={data.settings.displayMode}
                    privacyShield={data.settings.privacyShield}
                    isDemo={data.mode === 'demo'}
                    nowMs={nowMs}
                    installingHook={installingHook}
                    onSync={(target) => setSyncTarget(target)}
                    onInstallClaudeHook={handleInstallClaudeHook}
                  />
                ))}
              </div>
            </section>

            {/* 7-Day Activity Heatmap */}
            <UsageHeatmap providers={data.providers} privacyShield={data.settings.privacyShield} />

            {/* Minimal Footer */}
            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/6 pt-4 pb-6 font-mono text-[11px] text-zinc-500">
              <span>100% local-first · zero telemetry · bound to 127.0.0.1</span>
              <span className={data.settings.privacyShield ? 'privacy-blur' : 'privacy-clear'}>
                state: {data.dataFilePath}
              </span>
            </footer>
          </>
        ) : (
          <SimpleDashboard
            providers={data.providers}
            routing={data.routing}
            privacyShield={data.settings.privacyShield}
            isDemo={data.mode === 'demo'}
            nowMs={nowMs}
            installingHook={installingHook}
            onSync={(target) => setSyncTarget(target)}
            onQuickPercent={handleQuickPercent}
            onInstallClaudeHook={handleInstallClaudeHook}
          />
        )}
      </main>

      {/* Drawers & Modals */}
      <ManualSyncDrawer
        provider={syncTarget}
        customPath={syncTarget ? data.settings.customPaths[syncTarget.id] ?? '' : ''}
        onClose={() => setSyncTarget(null)}
        onSave={handleManualSave}
      />

      <SettingsDrawer
        open={settingsOpen}
        initialTab={settingsTab}
        settings={data.settings}
        privacyShield={data.settings.privacyShield}
        onClose={() => setSettingsOpen(false)}
        onSaveSettings={handleSaveSettings}
        onTestAlert={() =>
          notifyUser(
            'tokendeck test alert',
            'You will be notified at 85% usage and when a depleted 5h pool resets.',
            'healthy',
          )
        }
      />

      <CommandPalette
        open={paletteOpen}
        providers={data.providers}
        mode={data.mode}
        detailedMode={data.settings.detailedMode}
        privacyShield={data.settings.privacyShield}
        onClose={() => setPaletteOpen(false)}
        onSyncProvider={(p) => setSyncTarget(p)}
        onToggleDetailed={handleToggleDetailed}
        onToggleDemo={toggleDemo}
        onTogglePrivacy={handleTogglePrivacy}
        onDisplayMode={handleDisplayMode}
        onExportCard={() => setShareOpen(true)}
        onInspectPaths={() => openSettings('paths')}
        onOpenSettings={() => openSettings('routing')}
        onRescan={handleRescan}
      />

      <ExportCardModal
        open={shareOpen}
        data={data}
        defaultPrivacyShield={data.settings.privacyShield}
        onClose={() => setShareOpen(false)}
      />

      {/* Non-blocking Toasts */}
      {toasts.length > 0 && (
        <div className="fixed right-4 bottom-4 z-50 flex flex-col gap-2">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`rounded-lg border px-3.5 py-2.5 shadow-xl backdrop-blur-md ${
                t.tone === 'warning'
                  ? 'border-[#FBBF24]/30 bg-[#1A160B]/95 text-[#FDE68A]'
                  : t.tone === 'healthy'
                    ? 'border-[#34D399]/30 bg-[#0B1713]/95 text-[#6EE7B7]'
                    : 'border-white/12 bg-[#141418]/95 text-zinc-100'
              }`}
            >
              <p className="text-xs font-semibold">{t.title}</p>
              <p className="mt-0.5 text-[11px] opacity-85">{t.body}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
