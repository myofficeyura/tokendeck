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
  const rawAgent = params?.get('agent');
  const initialAgent: ProviderId | null =
    rawAgent === 'anthropic' || rawAgent === 'openai' || rawAgent === 'antigravity'
      ? rawAgent
      : null;

  const [demoMode, setDemoMode] = useState(initialDemo);
  const [selectedAgentId, setSelectedAgentId] = useState<ProviderId | null>(initialAgent);
  const [detailSection, setDetailSection] = useState<DetailSection>('overview');
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [installingHook, setInstallingHook] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [settingsOpen, setSettingsOpen] = useState(false);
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
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (demoMode) return;
    const poll = setInterval(() => load(false, false), 30_000);
    return () => clearInterval(poll);
  }, [demoMode, load]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (e.key === 'Escape' && selectedAgentId && !settingsOpen && !paletteOpen && !shareOpen) {
        if (detailSection !== 'overview') setDetailSection('overview');
        else setSelectedAgentId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedAgentId, detailSection, settingsOpen, paletteOpen, shareOpen]);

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

  const handleSaveSettings = async (patch: Partial<AppSettings>) => {
    const updated = await saveSettings(patch, demoMode);
    setData(updated);
  };

  const handleTogglePrivacy = () => {
    if (!data) return;
    handleSaveSettings({ privacyShield: !data.settings.privacyShield });
  };

  const handleRescan = async () => {
    setIsScanning(true);
    try {
      const updated = await rescanProviders(demoMode);
      setData(updated);
      pushToast('Refreshed', 'Synced from official local sources.', 'healthy');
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
    setDemoMode(false);
    setData(result.dashboard);
    pushToast('Saved', 'Next live prompt updates automatically.', 'healthy');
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
          ? '7-Day Activity'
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
      <div className="flex min-h-screen items-center justify-center bg-[#09090B] text-zinc-400">
        <div className="flex items-center gap-2.5 font-mono text-xs">
          <span className="h-2 w-2 animate-pulse rounded-sm bg-[#34D399]" />
          <span>Loading live quotas…</span>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090B] px-4">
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

  return (
    <div className="min-h-screen bg-[#09090B] text-[#FAFAFA]">
      <Header
        mode={data.mode}
        privacyShield={data.settings.privacyShield}
        isScanning={isScanning}
        backLabel={backLabel}
        title={headerTitle}
        onBack={handleBack}
        onToggleDemo={toggleDemo}
        onTogglePrivacy={handleTogglePrivacy}
        onRescan={handleRescan}
        onOpenShare={() => setShareOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="mx-auto max-w-3xl px-4 py-6 sm:px-5 sm:py-8">
        {selectedProvider ? (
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
        ) : (
          <div className="view-slide-back space-y-3.5">
            {data.providers.map((provider) => (
              <ProviderCard
                key={provider.id}
                provider={provider}
                privacyShield={data.settings.privacyShield}
                isDemo={data.mode === 'demo'}
                nowMs={nowMs}
                installingHook={installingHook}
                onOpen={(p) => {
                  setDetailSection('overview');
                  setSelectedAgentId(p.id);
                }}
                onInstallClaudeHook={handleInstallClaudeHook}
              />
            ))}

            <p className="pt-3 text-center font-mono text-[10.5px] text-zinc-600">
              {data.mode === 'demo'
                ? 'Demo data · click any agent to inspect'
                : '100% local · tap any agent for sync & activity'}
            </p>
          </div>
        )}
      </main>

      <SettingsDrawer
        open={settingsOpen}
        settings={data.settings}
        privacyShield={data.settings.privacyShield}
        onClose={() => setSettingsOpen(false)}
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
        onClose={() => setPaletteOpen(false)}
        onOpenProvider={(p) => {
          setDetailSection('overview');
          setSelectedAgentId(p.id);
        }}
        onToggleDemo={toggleDemo}
        onTogglePrivacy={handleTogglePrivacy}
        onExportCard={() => setShareOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onRescan={handleRescan}
      />

      <ExportCardModal
        open={shareOpen}
        data={data}
        defaultPrivacyShield={data.settings.privacyShield}
        onClose={() => setShareOpen(false)}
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
