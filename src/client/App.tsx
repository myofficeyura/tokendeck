import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  AppSettings,
  DashboardResponse,
  HealthStatus,
  ProviderId,
  ProviderManualState,
} from '../shared/types.js';
import {
  fetchDashboard,
  installClaudeHook,
  rescanProviders,
  saveManualSync,
  saveSettings,
} from './lib/api.js';
import { playQuotaChime } from './lib/sound.js';
import { takeSpeedWarnings } from './lib/speedWarnings.js';
import { Header } from './components/Header.tsx';
import { ProviderCard } from './components/ProviderCard.tsx';
import type { MeterStyle } from './components/Meters.tsx';
import { AgentDetailView, type DetailSection } from './components/AgentDetailView.tsx';
import { SettingsDrawer } from './components/SettingsDrawer.tsx';
import { CommandPalette } from './components/CommandPalette.tsx';
import { ExportCardModal } from './components/ExportCardModal.tsx';
import { PhoneConnectModal } from './components/PhoneConnectModal.tsx';

// Bump the version whenever DashboardResponse changes shape
const LIVE_CACHE_KEY = 'tokendeck_live_cache_v210';
const OLED_DIM_KEY = 'tokendeck_oled_dim';
const METER_STYLE_KEY = 'tokendeck_meter_style';
const SHOW_TOKENS_KEY = 'tokendeck_show_tokens';

const params = new URLSearchParams(window.location.search);
const isDeskParam = params.get('desk') === '1';
const isPhoneClient =
  isDeskParam ||
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
  !['localhost', '127.0.0.1'].includes(window.location.hostname);

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function readCachedLiveDashboard(): DashboardResponse | null {
  try {
    const cached = JSON.parse(readStorage(LIVE_CACHE_KEY) ?? 'null') as DashboardResponse | null;
    return cached && { ...cached, refreshing: true };
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage is full or blocked: the next start is slower and back to the default look
  }
}

/** Returns false where the browser has none (phones) or does not allow them. */
function showNotification(title: string, body: string): boolean {
  try {
    if (Notification.permission !== 'granted') return false;
    new Notification(title, { body });
    return true;
  } catch {
    return false;
  }
}

function updateTabIndicator(providers: DashboardResponse['providers']): void {
  const usingCredits = providers.some((p) => p.credits.usingCredits);
  const used = providers.flatMap((p) => p.fiveHour.usedPercent ?? []);
  const minLeft = usingCredits ? 0 : 100 - Math.max(0, ...used);

  document.title = usingCredits
    ? 'Credits · tokendeck'
    : used.length > 0
      ? `${minLeft}% · tokendeck`
      : 'tokendeck';

  const accent = minLeft === 0 ? '#F87171' : minLeft <= 15 ? '#FBBF24' : '#34D399';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#09090B"/><rect x="7" y="7" width="18" height="18" rx="4" fill="${accent}"/></svg>`;
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (link) link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

interface ToastMessage {
  id: number;
  title: string;
  body: string;
  tone: 'info' | 'warning' | 'healthy';
}

export default function App() {
  const [demoMode, setDemoMode] = useState(params.get('demo') === 'true');
  const [selectedAgentId, setSelectedAgentId] = useState(params.get('agent') as ProviderId | null);
  const [detailSection, setDetailSection] = useState<DetailSection>('overview');
  const [data, setData] = useState(() => (demoMode ? null : readCachedLiveDashboard()));
  const [error, setError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [installingHook, setInstallingHook] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [oledDim, setOledDim] = useState(() => readStorage(OLED_DIM_KEY) === 'true');
  const [meterStyle, setMeterStyle] = useState<MeterStyle>(() =>
    readStorage(METER_STYLE_KEY) === 'bars' ? 'bars' : 'gauge',
  );
  const [showTokens, setShowTokens] = useState(() => readStorage(SHOW_TOKENS_KEY) === 'true');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [dialog, setDialog] = useState<'settings' | 'palette' | 'share' | 'phone' | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const prevStatusRef = useRef<Partial<Record<ProviderId, HealthStatus>>>({});
  const speedWarnedRef = useRef<Set<string> | null>(null);
  const toastIdRef = useRef(1);
  const requestIdRef = useRef(0);
  const shownRequestIdRef = useRef(0);

  const isDeskMode =
    isDeskParam ||
    window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;

  const pushToast = useCallback(
    (title: string, body: string, tone: ToastMessage['tone'] = 'info') => {
      const id = toastIdRef.current++;
      setToasts((prev) => [...prev.slice(-2), { id, title, body, tone }]);
      setTimeout(
        () => setToasts((prev) => prev.filter((t) => t.id !== id)),
        tone === 'warning' ? 10_000 : 4000,
      );
    },
    [],
  );

  /** Shows the dashboard a request returns, unless a newer request already answered. */
  const show = useCallback(async (request: Promise<DashboardResponse>) => {
    const requestId = ++requestIdRef.current;
    const res = await request;
    if (requestId < shownRequestIdRef.current) return;
    shownRequestIdRef.current = requestId;
    setData(res);
    setError(null);
    if (res.mode === 'live') writeStorage(LIVE_CACHE_KEY, JSON.stringify(res));
  }, []);

  /** Like `show`, for something the user did: a failure becomes a toast. Resolves to success. */
  const submit = useCallback(
    async (action: string, request: Promise<DashboardResponse>) => {
      try {
        await show(request);
        return true;
      } catch (err) {
        pushToast(`${action} failed`, (err as Error).message, 'warning');
        return false;
      }
    },
    [show, pushToast],
  );

  const load = useCallback(
    async (demo: boolean) => {
      try {
        await show(fetchDashboard(demo));
      } catch (err) {
        setError((err as Error).message);
        setData((prev) => prev && { ...prev, refreshing: false });
      }
    },
    [show],
  );

  useEffect(() => {
    const url = new URL(window.location.href);
    if (demoMode) url.searchParams.set('demo', 'true');
    else url.searchParams.delete('demo');
    window.history.replaceState({}, '', url);
    void load(demoMode);
    if (demoMode) return;

    const source = new EventSource('/api/events');
    source.addEventListener('update', () => void load(false));
    const poll = setInterval(() => void load(false), 60_000);
    return () => {
      source.close();
      clearInterval(poll);
    };
  }, [demoMode, load]);

  useEffect(() => {
    if (data) updateTabIndicator(data.providers);
  }, [data]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useLayoutEffect(() => {
    document.documentElement.classList.toggle('oled-dim', oledDim);
    writeStorage(OLED_DIM_KEY, String(oledDim));
  }, [oledDim]);

  useEffect(() => writeStorage(METER_STYLE_KEY, meterStyle), [meterStyle]);
  useEffect(() => writeStorage(SHOW_TOKENS_KEY, String(showTokens)), [showTokens]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      pushToast('Tip', 'Use Add to Home Screen for fullscreen on this browser.');
    }
  }, [pushToast]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (!isFullscreen && !isDeskMode) return;
    let lock: WakeLockSentinel | null = null;
    let ended = false;

    const requestLock = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        lock = await navigator.wakeLock.request('screen');
        if (ended) await lock.release();
      } catch {
        // Unsupported or blocked
      }
    };

    void requestLock();
    document.addEventListener('visibilitychange', requestLock);
    return () => {
      ended = true;
      document.removeEventListener('visibilitychange', requestLock);
      void lock?.release().catch(() => {});
    };
  }, [isFullscreen, isDeskMode]);

  const goBack = useCallback(() => {
    if (detailSection !== 'overview') setDetailSection('overview');
    else setSelectedAgentId(null);
  }, [detailSection]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && key === 'k') {
        e.preventDefault();
        setDialog((open) => (open === 'palette' ? null : (open ?? 'palette')));
      } else if (key === 'escape') {
        if (dialog) setDialog(null);
        else goBack();
      } else if (key === 'f' && !dialog && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if ((e.target as HTMLElement).closest('input, textarea')) return;
        e.preventDefault();
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dialog, goBack, toggleFullscreen]);

  useEffect(() => {
    if (data?.mode !== 'live') return;
    const prev = prevStatusRef.current;
    // Usage is unknown between a reset and the next reading; compare across that gap
    prevStatusRef.current = Object.fromEntries(
      data.providers.map((p) => [p.id, p.status === 'unknown' ? (prev[p.id] ?? p.status) : p.status]),
    );
    // What was already too fast when the page opened is on screen, no need to warn about it
    const isFirst = speedWarnedRef.current === null;
    const speedWarnings = takeSpeedWarnings(data.providers, (speedWarnedRef.current ??= new Set()), Date.now());
    if (!data.settings.alertsEnabled) return;

    const notify = (title: string, body: string, tone: 'warning' | 'healthy') => {
      pushToast(title, body, tone);
      if (data.settings.soundEnabled) playQuotaChime(tone === 'healthy' ? 'reset' : 'warning');
      // Also while the page is open on another monitor: the toast alone is easy to miss there
      if (!document.hasFocus()) showNotification(title, body);
    };

    if (!isFirst) for (const { title, body } of speedWarnings) notify(title, body, 'warning');

    for (const p of data.providers) {
      const old = prev[p.id];
      if (!old || old === 'unknown' || old === p.status) continue;
      if (p.status === 'credits') {
        notify(`${p.name} quota low`, 'Now burning Extra Credits.', 'warning');
      } else if (old === 'healthy' && (p.status === 'warning' || p.status === 'depleted')) {
        notify(
          `${p.name} quota low`,
          `Reached ${data.settings.warningThresholdPercent}% warning level.`,
          'warning',
        );
      } else if (p.status === 'healthy' && (old === 'depleted' || old === 'credits')) {
        notify(`${p.name} reset`, 'Rolling 5-hour window is ready again.', 'healthy');
      }
    }
  }, [data, pushToast]);

  const handleSaveSettings = useCallback(
    (patch: Partial<AppSettings>) => submit('Saving settings', saveSettings(patch, demoMode)),
    [demoMode, submit],
  );

  const handleRescan = useCallback(async () => {
    setIsScanning(true);
    if (await submit('Refresh', rescanProviders(demoMode))) {
      pushToast('Refreshed', 'Synced from official local sources.', 'healthy');
    }
    setIsScanning(false);
  }, [demoMode, submit, pushToast]);

  const handleInstallClaudeHook = useCallback(async () => {
    setInstallingHook(true);
    if (await submit('Hook install', installClaudeHook())) {
      setDemoMode(false);
      pushToast('Claude Code linked', 'Updates automatically on your next prompt.', 'healthy');
    }
    setInstallingHook(false);
  }, [submit, pushToast]);

  const handleManualSave = async (
    providerId: ProviderId,
    manual: ProviderManualState,
    customPath?: string,
  ) => {
    if (customPath !== undefined) {
      const customPaths = { ...data?.settings.customPaths, [providerId]: customPath };
      if (!(await handleSaveSettings({ customPaths }))) return false;
    }
    if (!(await submit('Save', saveManualSync(providerId, manual)))) return false;
    setDemoMode(false);
    pushToast('Saved', 'Next live prompt updates automatically.', 'healthy');
    return true;
  };

  const handleOpenProvider = useCallback((id: ProviderId) => {
    setDetailSection('overview');
    setSelectedAgentId(id);
  }, []);

  if (!data) {
    return error ? (
      <div className="flex min-h-dvh items-center justify-center px-4">
        <div className="max-w-sm rounded-2xl border border-white/10 bg-[#111114] p-6 text-center">
          <p className="text-sm font-semibold text-zinc-100">Unable to load tokendeck</p>
          <p className="mt-2 text-xs text-zinc-400">{error}</p>
          <button
            type="button"
            onClick={() => load(demoMode)}
            className="mt-4 rounded-xl bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950"
          >
            Retry
          </button>
        </div>
      </div>
    ) : (
      <div className="flex min-h-dvh items-center justify-center text-zinc-400">
        <div className="flex items-center gap-2.5 font-mono text-xs">
          <span className="h-2 w-2 animate-pulse rounded-sm bg-[#34D399]" />
          <span>Loading live quotas…</span>
        </div>
      </div>
    );
  }

  const { providers, settings } = data;
  const selectedProvider = providers.find((p) => p.id === selectedAgentId);
  const closeDialog = () => setDialog(null);
  const toggleDemo = () => setDemoMode((on) => !on);
  const togglePrivacy = () => void handleSaveSettings({ privacyShield: !settings.privacyShield });

  const card = (id: ProviderId) => {
    const provider = providers.find((p) => p.id === id);
    return (
      provider && (
        <ProviderCard
          provider={provider}
          meterStyle={meterStyle}
          showTokens={showTokens}
          mode={data.mode}
          privacyShield={settings.privacyShield}
          nowMs={nowMs}
          installingHook={installingHook}
          onOpen={handleOpenProvider}
          onInstallClaudeHook={handleInstallClaudeHook}
        />
      )
    );
  };

  return (
    <>
      <div
        className={`flex w-full flex-col ${selectedProvider ? 'min-h-dvh' : 'h-dvh overflow-hidden'}`}
        // React 18 has no typed `inert` prop; it keeps Tab and clicks inside the open dialog
        {...(dialog ? { inert: '' } : {})}
      >
        <Header
          isRefreshing={isScanning || data.refreshing}
          isFullscreen={isFullscreen}
          showPhoneButton={!isPhoneClient}
          backLabel={
            selectedProvider ? (detailSection === 'overview' ? 'Agents' : selectedProvider.name) : null
          }
          title={
            selectedProvider
              ? { overview: selectedProvider.name, sync: 'Sync & Credits', activity: 'Activity' }[detailSection]
              : null
          }
          onBack={goBack}
          onRescan={handleRescan}
          onOpenPhone={() => setDialog('phone')}
          onToggleFullscreen={toggleFullscreen}
          onOpenShare={() => setDialog('share')}
          onOpenSettings={() => setDialog('settings')}
        />

        {selectedProvider ? (
          <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-5 sm:px-5 sm:py-6">
            <AgentDetailView
              key={selectedProvider.id}
              provider={selectedProvider}
              meterStyle={meterStyle}
              mode={data.mode}
              section={detailSection}
              customPath={settings.customPaths[selectedProvider.id] ?? ''}
              privacyShield={settings.privacyShield}
              nowMs={nowMs}
              installingHook={installingHook}
              onSectionChange={setDetailSection}
              onSaveManual={handleManualSave}
              onInstallClaudeHook={handleInstallClaudeHook}
            />
          </main>
        ) : (
          <main className="flex min-h-0 w-full flex-1 flex-col p-2 sm:p-3 lg:p-4 xl:p-5 [@media(max-height:520px)]:p-1.5">
            {/* Left half: Claude Code over Codex. Right half: Antigravity. */}
            <div
              className={`view-slide-back grid min-h-0 w-full flex-1 grid-cols-1 gap-2 sm:grid-cols-2 sm:grid-rows-1 sm:gap-3 lg:gap-4 [@media(max-height:520px)]:gap-2 ${
                meterStyle === 'gauge'
                  ? 'grid-rows-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.6fr)]'
                  : 'grid-rows-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.08fr)]'
              }`}
            >
              <div className="contents sm:grid sm:h-full sm:min-h-0 sm:grid-rows-2 sm:gap-3 lg:gap-4 [@media(max-height:520px)]:gap-2">
                {card('anthropic')}
                {card('openai')}
              </div>
              {card('antigravity')}
            </div>
          </main>
        )}
      </div>

      {dialog === 'settings' && (
        <SettingsDrawer
          data={data}
          meterStyle={meterStyle}
          showTokens={showTokens}
          oledDim={oledDim}
          onClose={closeDialog}
          onToggleDemo={toggleDemo}
          onTogglePrivacy={togglePrivacy}
          onMeterStyleChange={setMeterStyle}
          onToggleTokens={() => setShowTokens((on) => !on)}
          onToggleOledDim={() => setOledDim((on) => !on)}
          onSaveSettings={handleSaveSettings}
          onTestAlert={() =>
            showNotification('tokendeck test alert', 'This is how alerts look.')
              ? pushToast('Test alert sent', 'It should show up as a system notification.', 'healthy')
              : pushToast('Alerts show only on this page', 'The browser does not allow notifications for it.', 'warning')
          }
        />
      )}
      {dialog === 'palette' && (
        <CommandPalette
          data={data}
          showPhoneAction={!isPhoneClient}
          onClose={closeDialog}
          onOpenProvider={handleOpenProvider}
          onToggleDemo={toggleDemo}
          onTogglePrivacy={togglePrivacy}
          onExportCard={() => setDialog('share')}
          onOpenPhone={() => setDialog('phone')}
          onToggleFullscreen={toggleFullscreen}
          onOpenSettings={() => setDialog('settings')}
          onRescan={handleRescan}
        />
      )}
      {dialog === 'share' && <ExportCardModal data={data} onClose={closeDialog} />}
      {dialog === 'phone' && <PhoneConnectModal onClose={closeDialog} />}

      <div role="status" className="fixed right-4 bottom-4 z-50 flex flex-col gap-2">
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
    </>
  );
}
