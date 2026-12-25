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
import { playQuotaChime } from './lib/sound.js';
import { Header } from './components/Header.tsx';
import { ProviderCard } from './components/ProviderCard.tsx';
import { AgentDetailView, type DetailSection } from './components/AgentDetailView.tsx';
import { SettingsDrawer } from './components/SettingsDrawer.tsx';
import { CommandPalette } from './components/CommandPalette.tsx';
import { ExportCardModal } from './components/ExportCardModal.tsx';
import { PhoneConnectModal } from './components/PhoneConnectModal.tsx';

const LIVE_CACHE_KEY = 'tokendeck_live_cache_v27';
const OLED_DIM_KEY = 'tokendeck_oled_dim';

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

function updateDynamicTabIndicator(data: DashboardResponse): void {
  try {
    let minLeft = 100;
    let hasCredits = false;
    let hasData = false;
    for (const p of data.providers) {
      if (p.credits.usingCredits) {
        hasCredits = true;
        minLeft = 0;
        hasData = true;
      } else if (p.subQuotas) {
        for (const s of p.subQuotas) {
          if (typeof s.usedPercent === 'number') {
            hasData = true;
            minLeft = Math.min(minLeft, Math.max(0, 100 - s.usedPercent));
          }
        }
      } else if (typeof p.fiveHour.usedPercent === 'number') {
        hasData = true;
        minLeft = Math.min(minLeft, Math.max(0, 100 - p.fiveHour.usedPercent));
      }
    }

    if (hasData) {
      document.title = hasCredits ? 'Credits · tokendeck' : `${Math.round(minLeft)}% · tokendeck`;
    } else {
      document.title = 'tokendeck';
    }

    const accent = hasCredits || minLeft === 0 ? '#F87171' : minLeft <= 15 ? '#FBBF24' : '#34D399';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#09090B"/><rect x="7" y="7" width="18" height="18" rx="4" fill="${accent}"/></svg>`;
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (link) {
      link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    }
  } catch {
    // Ignore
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
  const [oledDim, setOledDim] = useState(() => {
    try {
      return localStorage.getItem(OLED_DIM_KEY) === 'true';
    } catch {
      return false;
    }
  });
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
      if (data?.settings.soundEnabled) {
        playQuotaChime(tone === 'healthy' ? 'reset' : 'warning');
      }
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
    [pushToast, data?.settings.soundEnabled],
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

  useEffect(() => {
    if (data) updateDynamicTabIndicator(data);
  }, [data]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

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

  const toggleOledDim = useCallback(() => {
    setOledDim((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(OLED_DIM_KEY, String(next));
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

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
        // Unsupported or blocked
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
        ? 'Sync & Credits'
        : 'Activity'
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

  const claude = data.providers.find((p) => p.id === 'anthropic') ?? null;
  const codex = data.providers.find((p) => p.id === 'openai') ?? null;
  const antigravity = data.providers.find((p) => p.id === 'antigravity') ?? null;

  const isHomeView = !selectedProvider;

  return (
    <div
      className={`flex w-full flex-col bg-[#09090B] text-[#FAFAFA] ${
        isHomeView ? 'h-dvh overflow-hidden' : 'min-h-dvh'
      } ${oledDim ? 'oled-dim' : ''}`}
    >
      <Header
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
          {/* 50/50 Split Balanced Deck: Left (4 bars: Claude Code + Codex) | Right (4 bars: Antigravity) */}
          <div className="view-slide-back grid min-h-0 w-full flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.08fr)] gap-2 sm:grid-cols-2 sm:grid-rows-1 sm:gap-3 lg:gap-4 [@media(max-height:520px)]:gap-2">
            <div className="contents sm:grid sm:h-full sm:min-h-0 sm:grid-rows-2 sm:gap-3 lg:gap-4 [@media(max-height:520px)]:gap-2">
              {claude && (
                <ProviderCard
                  provider={claude}
                  privacyShield={data.settings.privacyShield}
                  isDemo={data.mode === 'demo'}
                  nowMs={nowMs}
                  installingHook={installingHook}
                  onOpen={handleOpenProvider}
                  onInstallClaudeHook={handleInstallClaudeHook}
                />
              )}
              {codex && (
                <ProviderCard
                  provider={codex}
                  privacyShield={data.settings.privacyShield}
                  isDemo={data.mode === 'demo'}
                  nowMs={nowMs}
                  installingHook={installingHook}
                  onOpen={handleOpenProvider}
                  onInstallClaudeHook={handleInstallClaudeHook}
                />
              )}
            </div>

            {antigravity && (
              <ProviderCard
                provider={antigravity}
                privacyShield={data.settings.privacyShield}
                isDemo={data.mode === 'demo'}
                nowMs={nowMs}
                installingHook={installingHook}
                onOpen={handleOpenProvider}
                onInstallClaudeHook={handleInstallClaudeHook}
              />
            )}
          </div>
        </main>
      )}

      <SettingsDrawer
        open={settingsOpen}
        mode={data.mode}
        data={data}
        settings={data.settings}
        privacyShield={data.settings.privacyShield}
        oledDim={oledDim}
        onClose={() => setSettingsOpen(false)}
        onToggleDemo={toggleDemo}
        onTogglePrivacy={handleTogglePrivacy}
        onToggleOledDim={toggleOledDim}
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
