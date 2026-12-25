import {
  Bell,
  BellOff,
  Command,
  Eye,
  EyeOff,
  RefreshCw,
  Settings,
  Share2,
  Sparkles,
} from 'lucide-react';
import type { DisplayMode } from '../../shared/types.js';

interface HeaderProps {
  mode: 'live' | 'demo';
  detailedMode: boolean;
  displayMode: DisplayMode;
  privacyShield: boolean;
  alertsEnabled: boolean;
  isScanning: boolean;
  onToggleDetailed: () => void;
  onDisplayModeChange: (mode: DisplayMode) => void;
  onToggleDemo: () => void;
  onTogglePrivacy: () => void;
  onToggleAlerts: () => void;
  onRescan: () => void;
  onOpenShare: () => void;
  onOpenPalette: () => void;
  onOpenSettings: () => void;
}

const DISPLAY_OPTIONS: Array<{ id: DisplayMode; label: string; title: string }> = [
  { id: 'both', label: 'Both', title: 'Show dollar balance and percentage' },
  { id: 'percent', label: '%', title: 'Percentage only' },
  { id: 'dollars', label: '$', title: 'Dollar balance only' },
  { id: 'compact', label: 'Slim', title: 'Compact bar and timer only' },
];

export function Header({
  mode,
  detailedMode,
  displayMode,
  privacyShield,
  alertsEnabled,
  isScanning,
  onToggleDetailed,
  onDisplayModeChange,
  onToggleDemo,
  onTogglePrivacy,
  onToggleAlerts,
  onRescan,
  onOpenShare,
  onOpenPalette,
  onOpenSettings,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-white/8 bg-[#09090B]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Brand */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2.5">
            <span className="h-2.5 w-2.5 rounded-[3px] bg-[#34D399]" aria-hidden="true" />
            <span className="text-[15px] font-semibold tracking-tight text-zinc-50">
              tokendeck
            </span>
          </div>
          {detailedMode && (
            <span className="hidden rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5 font-mono text-[11px] text-zinc-400 sm:inline-flex">
              {mode === 'demo' ? 'demo mode' : 'local · 127.0.0.1'}
            </span>
          )}
        </div>

        {/* Right Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Simple / Detailed Toggle Switch */}
          <button
            type="button"
            role="switch"
            aria-checked={detailedMode}
            onClick={onToggleDetailed}
            title={
              detailedMode
                ? 'Switch to Simple Mode (numbers only)'
                : 'Switch to Detailed Mode (full analytics)'
            }
            className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#111114] px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.05]"
          >
            <span className={detailedMode ? 'text-zinc-500' : 'text-zinc-100'}>Simple</span>
            <span
              className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                detailedMode ? 'bg-[#34D399]/80' : 'bg-zinc-700'
              }`}
              aria-hidden="true"
            >
              <span
                className={`inline-block h-3 w-3 transform rounded-full bg-zinc-950 transition-transform ${
                  detailedMode ? 'translate-x-3.5' : 'translate-x-0.5'
                }`}
              />
            </span>
            <span className={detailedMode ? 'text-zinc-100' : 'text-zinc-500'}>Detailed</span>
          </button>

          {/* Detailed-only Display Mode Segmented Switcher */}
          {detailedMode && (
            <div
              className="inline-flex items-center rounded-lg border border-white/10 bg-[#111114] p-0.5"
              role="group"
              aria-label="Quota display mode"
            >
              {DISPLAY_OPTIONS.map((opt) => {
                const active = displayMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.title}
                    onClick={() => onDisplayModeChange(opt.id)}
                    className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                      active
                        ? 'bg-zinc-100 text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Demo Mode Toggle */}
          <button
            type="button"
            onClick={onToggleDemo}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              mode === 'demo'
                ? 'border-[#34D399]/30 bg-[#34D399]/10 text-[#6EE7B7]'
                : 'border-white/10 bg-[#111114] text-zinc-300 hover:bg-white/[0.06]'
            }`}
            title="Toggle realistic Demo Mode data"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{mode === 'demo' ? 'Demo On' : 'Demo'}</span>
          </button>

          {/* Privacy Shield */}
          <button
            type="button"
            onClick={onTogglePrivacy}
            title={privacyShield ? 'Show balances & paths' : 'Blur balances for screenshots'}
            aria-label={privacyShield ? 'Disable Privacy Shield' : 'Enable Privacy Shield'}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
              privacyShield
                ? 'border-[#FBBF24]/30 bg-[#FBBF24]/10 text-[#FDE68A]'
                : 'border-white/10 bg-[#111114] text-zinc-400 hover:text-zinc-100'
            }`}
          >
            {privacyShield ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>

          {/* Detailed-only Alerts */}
          {detailedMode && (
            <button
              type="button"
              onClick={onToggleAlerts}
              title={
                alertsEnabled
                  ? 'Browser alerts active (85% warning & pool resets)'
                  : 'Enable browser alerts'
              }
              aria-label={alertsEnabled ? 'Disable alerts' : 'Enable alerts'}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                alertsEnabled
                  ? 'border-[#34D399]/30 bg-[#34D399]/10 text-[#6EE7B7]'
                  : 'border-white/10 bg-[#111114] text-zinc-400 hover:text-zinc-100'
              }`}
            >
              {alertsEnabled ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
            </button>
          )}

          {/* Rescan */}
          <button
            type="button"
            onClick={onRescan}
            disabled={isScanning}
            title="Rescan local logs"
            aria-label="Rescan local logs"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#111114] text-zinc-400 transition-colors hover:text-zinc-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin' : ''}`} />
          </button>

          {/* Detailed-only Share PNG */}
          {detailedMode && (
            <button
              type="button"
              onClick={onOpenShare}
              title="Export shareable PNG usage card"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#111114] px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.06]"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Share</span>
            </button>
          )}

          {/* Detailed-only Cmd+K */}
          {detailedMode && (
            <button
              type="button"
              onClick={onOpenPalette}
              title="Command Palette (Cmd/Ctrl + K)"
              className="hidden items-center gap-1.5 rounded-lg border border-white/10 bg-[#111114] px-2.5 py-1.5 font-mono text-[11px] text-zinc-400 transition-colors hover:text-zinc-100 sm:inline-flex"
            >
              <Command className="h-3 w-3" />
              <span>K</span>
            </button>
          )}

          {/* Settings */}
          <button
            type="button"
            onClick={onOpenSettings}
            title="Settings (routing rules, paths, pricing)"
            aria-label="Open settings"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#111114] text-zinc-400 transition-colors hover:text-zinc-100"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
