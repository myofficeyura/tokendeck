import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AppSettings,
  DashboardResponse,
  HealthStatus,
  ProviderId,
  ProviderManualState,
} from '../shared/types.js';
import {
  fetchDashboard,
  installClaudeHookApi,
  rescanProviders,
  saveManualSync,
  saveSettings,
} from './lib/api.js';
import { Header } from './components/Header.tsx';
import { ProviderCard } from './components/ProviderCard.tsx';
import { AgentDetailView, type DetailSection } from './components/AgentDetailView.tsx';
import { SettingsDrawer } from './components/SettingsDrawer.tsx';
import { CommandPalette } from './components/CommandPalette.tsx';
import { ExportCardModal } from './components/ExportCardModal.tsx';
import { PhoneConnectModal } from './components/PhoneConnectModal.tsx';

const LIVE_CACHE_KEY = 'tokendeck_live_cache_v24';

function readCachedLiveDashboard(): DashboardResponse | null {
  try {
    const raw = localStorage.getItem(LIVE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DashboardResponse;
    if (parsed && Array.isArray(parsed.providers) && parsed.providers.length > 0 && parsed.settings) {
      return { ...parsed, refreshing: true };
    }
  } catch {
    // Ignore invalid cache
  }
  return null;
}

function writeCachedLiveDashboard(data: DashboardResponse): void {
  try {
    localStorage.setItem(LIVE_CACHE_KEY, JSON.stringify(data));
  } catch {
    // Ignore quota errors
  }
}

interface ToastMessage {
  id: number;
  title: string;
  body: string;
  tone: 'info' | 'warning' | 'healthy';
}

export default function App() {
  const params =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const initialDemo = params?.get('demo') === 'true';
  const isDeskParam = params?.get('desk') === '1';
  const rawAgent = params?.get('agent');
  const initialAgent: ProviderId | null =
    rawAgent === 'anthropic' || rawAgent === 'openai' || rawAgent === 'antigravity'
      ? rawAgent
      : null;

  const isStandalonePwa =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(display-mode: fullscreen), (display-mode: standalone)').matches;
  const isDeskMode = isDeskParam || Boolean(isStandalonePwa);

  const isMobileUa =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const isNonLocalHost =
    typeof window !== 'undefined' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1';
  const isPhoneClient = isMobileUa || isDeskParam || isNonLocalHost;

  const [demoMode, setDemoMode] = useState(initialDemo);
  const [selectedAgentId, setSelectedAgentId] = useState<ProviderId | null>(initialAgent);
  const [detailSection, setDetailSection] = useState<DetailSection>('overview');
  const [data, setData] = useState<DashboardResponse | null>(() =>
    initialDemo ? null : readCachedLiveDashboard(),
  );
  const [loading, setLoading] = useState(() => (initialDemo ? true : !readCachedLiveDashboard()));
  const [error, setError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [installingHook, setInstallingHook] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const prevStatusRef = useRef<Record<string, HealthStatus>>({});
  const toastIdRef = useRef(1);

  const pushToast = useCallback(
    (title: string, body: string, tone: ToastMessage['tone'] = 'info') => {
      const id = toastIdRef.current++;
      setToasts((prev) => [...prev.slice(-2), { id, title, body, tone }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4000);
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
          // Ignore restricted environments
        }
      }
    },
    [pushToast],
  );

  const load = useCallback(async (demo: boolean, refresh = false) => {
    try {
      const res = await fetchDashboard({ demo, refresh });
      setData(res);
      if (!demo) {
        writeCachedLiveDashboard(res);
      }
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

  // Parent clock ticks every 30s; sub-hour countdowns tick locally inside LiveCountdown
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Real-time SSE updates when background `agy usage --json` finishes + 60s fallback poll
  useEffect(() => {
    if (demoMode) return;
    let source: EventSource | null = null;
    try {
      source = new EventSource('/api/events');
      source.addEventListener('update', () => {
        void load(false, false);
      });
    } catch {
      // Fallback poll handles environments without EventSource
    }
    const poll = setInterval(() => {
      void load(false, false);
    }, 60_000);
    return () => {
      source?.close();
      clearInterval(poll);
    };
  }, [demoMode, load]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      } else {
        pushToast('Tip', 'Use Add to Home Screen for fullscreen on this browser.', 'info');
      }
    } catch {
      pushToast('Tip', 'Use Add to Home Screen for fullscreen on this browser.', 'info');
    }
  }, [pushToast]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Screen Wake Lock keeps phone / secondary monitor awake during fullscreen or desk mode
  useEffect(() => {
    if (!isFullscreen && !isDeskMode) return;
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;

    const requestLock = async () => {
      try {
        if ('wakeLock' in navigator && document.visibilityState === 'visible') {
          sentinel = await navigator.wakeLock.request('screen');
        }
      } catch {
        // Unsupported or blocked by power-saver mode
      }
    };

    void requestLock();
    const onVis = () => {
      if (!cancelled && document.visibilityState === 'visible') {
        void requestLock();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      void sentinel?.release().catch(() => {});
    };
  }, [isFullscreen, isDeskMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (
        !isTyping &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'f' &&
        !settingsOpen &&
        !paletteOpen &&
        !shareOpen &&
        !phoneOpen
      ) {
        e.preventDefault();
        void toggleFullscreen();
      } else if (
        e.key === 'Escape' &&
        selectedAgentId &&
        !settingsOpen &&
        !paletteOpen &&
        !shareOpen &&
        !phoneOpen
      ) {
        if (detailSection !== 'overview') setDetailSection('overview');
        else setSelectedAgentId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedAgentId, detailSection, settingsOpen, paletteOpen, shareOpen, phoneOpen, toggleFullscreen]);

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
            `${p.name} quota low`,
            p.credits.usingCredits
              ? 'Now burning Extra Credits.'
              : `Reached ${data.settings.warningThresholdPercent}% warning level.`,
            'warning',
          );
        } else if (p.status === 'healthy' && (oldStatus === 'depleted' || oldStatus === 'credits')) {
          notifyUser(`${p.name} reset`, 'Rolling 5-hour window is ready again.', 'healthy');
        }
      }
      prev[p.id] = p.status;
    }
  }, [data, notifyUser]);

  const handleSaveSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const updated = await saveSettings(patch, demoMode);
      setData(updated);
      if (!demoMode) writeCachedLiveDashboard(updated);
    },
    [demoMode],
  );

  const handleTogglePrivacy = useCallback(() => {
    if (!data) return;
    void handleSaveSettings({ privacyShield: !data.settings.privacyShield });
  }, [data, handleSaveSettings]);

  const handleRescan = useCallback(async () => {
    setIsScanning(true);
    try {
      const updated = await rescanProviders(demoMode);
      setData(updated);
      if (!demoMode) writeCachedLiveDashboard(updated);
      pushToast('Refreshed', 'Synced from official local sources.', 'healthy');
    } finally {
      setIsScanning(false);
    }
  }, [demoMode, pushToast]);

  const handleInstallClaudeHook = useCallback(async () => {
    setInstallingHook(true);
    try {
      const res = await installClaudeHookApi();
      setDemoMode(false);
      setData(res.dashboard);
      writeCachedLiveDashboard(res.dashboard);
      pushToast('Claude Code linked', 'Updates automatically on your next prompt.', 'healthy');
    } catch (err) {
      pushToast(
        'Hook install failed',
        err instanceof Error ? err.message : 'Unable to update ~/.claude/settings.json',
        'warning',
      );
    } finally {
      setInstallingHook(false);
    }
  }, [pushToast]);

  const handleManualSave = useCallback(
    async (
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
      setDemoMode(false);
      setData(result.dashboard);
      writeCachedLiveDashboard(result.dashboard);
      pushToast('Saved', 'Next live prompt updates automatically.', 'healthy');
    },
    [data, pushToast],
  );

  const toggleDemo = useCallback(() => {
    setDemoMode((prev) => {
      const next = !prev;
      const url = new URL(window.location.href);
      if (next) url.searchParams.set('demo', 'true');
      else url.searchParams.delete('demo');
      window.history.replaceState({}, '', url.toString());
      return next;
    });
  }, []);

  const handleOpenProvider = useCallback((p: { id: ProviderId }) => {
    setDetailSection('overview');
    setSelectedAgentId(p.id);
  }, []);

  const selectedProvider =
    selectedAgentId && data
      ? data.providers.find((p) => p.id === selectedAgentId) ?? null
      : null;

  const backLabel = selectedProvider
    ? detailSection === 'overview'
      ? 'Agents'
      : selectedProvider.name
    : null;

  const headerTitle = selectedProvider
    ? detailSection === 'overview'
      ? selectedProvider.name
      : detailSection === 'sync'
        ? 'Live Sync'
        : detailSection === 'activity'
          ? 'Activity'
          : 'Plan & Credits'
    : null;

  const handleBack = () => {
    if (detailSection !== 'overview') {
      setDetailSection('overview');
    } else {
      setSelectedAgentId(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#09090B] text-zinc-400">
        <div className="flex items-center gap-2.5 font-mono text-xs">
          <span className="h-2 w-2 animate-pulse rounded-sm bg-[#34D399]" />
          <span>Loading live quotas…</span>
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#09090B] px-4">
        <div className="max-w-sm rounded-2xl border border-white/10 bg-[#111114] p-6 text-center">
          <p className="text-sm font-semibold text-zinc-100">Unable to load tokendeck</p>
          <p className="mt-2 text-xs text-zinc-400">{error ?? 'Local API did not respond.'}</p>
          <button
            type="button"
            onClick={() => load(demoMode, true)}
            className="mt-4 rounded-xl bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const isHomeView = !selectedProvider;

  return (
    <div
      className={`flex w-full flex-col bg-[#09090B] text-[#FAFAFA] ${
        isHomeView ? 'h-dvh overflow-hidden' : 'min-h-dvh'
      }`}
    >
      <Header
        mode={data.mode}
        isRefreshing={isScanning || Boolean(data.refreshing)}
        isFullscreen={isFullscreen}
        showPhoneButton={!isPhoneClient}
        backLabel={backLabel}
        title={headerTitle}
        onBack={handleBack}
        onRescan={handleRescan}
        onOpenPhone={() => setPhoneOpen(true)}
        onToggleFullscreen={toggleFullscreen}
        onOpenShare={() => setShareOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {selectedProvider ? (
        <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-5 sm:px-5 sm:py-6">
          <AgentDetailView
            provider={selectedProvider}
            section={detailSection}
            customPath={data.settings.customPaths[selectedProvider.id] ?? ''}
            privacyShield={data.settings.privacyShield}
            isDemo={data.mode === 'demo'}
            nowMs={nowMs}
            installingHook={installingHook}
            onSectionChange={setDetailSection}
            onSaveManual={handleManualSave}
            onInstallClaudeHook={handleInstallClaudeHook}
          />
        </main>
      ) : (
        <main className="flex min-h-0 w-full flex-1 flex-col p-2 sm:p-3 lg:p-4 xl:p-5 [@media(max-height:520px)]:p-1.5">
          <div className="view-slide-back grid min-h-0 w-full flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)_minmax(0,1.08fr)_minmax(0,1fr)] gap-2 sm:grid-cols-3 sm:grid-rows-1 sm:gap-3 lg:gap-4 [@media(max-height:520px)]:gap-2">
            {data.providers.map((provider) => (
              <ProviderCard
                key={provider.id}
                provider={provider}
                privacyShield={data.settings.privacyShield}
                isDemo={data.mode === 'demo'}
                nowMs={nowMs}
                installingHook={installingHook}
                onOpen={handleOpenProvider}
                onInstallClaudeHook={handleInstallClaudeHook}
              />
            ))}
          </div>

          {!isFullscreen && !isDeskMode && (
            <p className="mt-2.5 hidden shrink-0 text-center font-mono text-[10.5px] text-zinc-600 lg:block [@media(max-height:520px)]:hidden">
              {data.mode === 'demo'
                ? 'Demo data · click any agent to inspect'
                : '100% local · click any agent for sync & activity'}
            </p>
          )}
        </main>
      )}

      <SettingsDrawer
        open={settingsOpen}
        mode={data.mode}
        settings={data.settings}
        privacyShield={data.settings.privacyShield}
        onClose={() => setSettingsOpen(false)}
        onToggleDemo={toggleDemo}
        onTogglePrivacy={handleTogglePrivacy}
        onSaveSettings={handleSaveSettings}
        onTestAlert={() =>
          notifyUser('tokendeck test alert', 'Low quota and reset notifications work.', 'healthy')
        }
      />

      <CommandPalette
        open={paletteOpen}
        providers={data.providers}
        mode={data.mode}
        privacyShield={data.settings.privacyShield}
        showPhoneAction={!isPhoneClient}
        onClose={() => setPaletteOpen(false)}
        onOpenProvider={handleOpenProvider}
        onToggleDemo={toggleDemo}
        onTogglePrivacy={handleTogglePrivacy}
        onExportCard={() => setShareOpen(true)}
        onOpenPhone={() => setPhoneOpen(true)}
        onToggleFullscreen={toggleFullscreen}
        onOpenSettings={() => setSettingsOpen(true)}
        onRescan={handleRescan}
      />

      <ExportCardModal
        open={shareOpen}
        data={data}
        defaultPrivacyShield={data.settings.privacyShield}
        onClose={() => setShareOpen(false)}
      />

      <PhoneConnectModal
        open={phoneOpen}
        onClose={() => setPhoneOpen(false)}
        onEnterFullscreen={toggleFullscreen}
      />

      {toasts.length > 0 && (
        <div className="fixed right-4 bottom-4 z-50 flex flex-col gap-2">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`rounded-xl border px-3.5 py-2.5 shadow-xl backdrop-blur-md ${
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
