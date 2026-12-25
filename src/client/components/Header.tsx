import {
  ChevronLeft,
  Maximize2,
  Minimize2,
  RefreshCw,
  Settings,
  Share2,
  Smartphone,
} from 'lucide-react';

interface HeaderProps {
  mode: 'live' | 'demo';
  isRefreshing: boolean;
  isFullscreen: boolean;
  backLabel?: string | null;
  title?: string | null;
  onBack?: () => void;
  onRescan: () => void;
  onOpenPhone: () => void;
  onToggleFullscreen: () => void;
  onOpenShare: () => void;
  onOpenSettings: () => void;
}

export function Header({
  mode,
  isRefreshing,
  isFullscreen,
  backLabel,
  title,
  onBack,
  onRescan,
  onOpenPhone,
  onToggleFullscreen,
  onOpenShare,
  onOpenSettings,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-white/8 bg-[#09090B]/95 backdrop-blur-sm">
      <div
        className={`mx-auto flex max-w-[1380px] items-center justify-between gap-3 px-3 sm:px-5 lg:px-6 ${
          isFullscreen ? 'py-2' : 'py-2.5'
        }`}
      >
        {/* Left: Brand or Nested Back Navigation */}
        <div className="flex min-w-0 items-center gap-2">
          {backLabel && onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="-ml-1.5 inline-flex min-w-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-50"
            >
              <ChevronLeft className="h-4 w-4 shrink-0 text-zinc-400" />
              <span className="truncate">{backLabel}</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-[3px] bg-[#34D399]" aria-hidden="true" />
              <span className="text-[14.5px] font-semibold tracking-tight text-zinc-50">
                tokendeck
              </span>
              {mode === 'demo' && (
                <span className="rounded border border-[#34D399]/30 bg-[#34D399]/10 px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wider text-[#6EE7B7]">
                  DEMO
                </span>
              )}
            </div>
          )}
          {title && (
            <>
              <span className="text-zinc-700">/</span>
              <span className="truncate text-[13px] font-semibold text-zinc-100">{title}</span>
            </>
          )}
        </div>

        {/* Right: Minimal Utility Icons */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onRescan}
            disabled={isRefreshing}
            title="Refresh live quotas"
            aria-label="Refresh"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#111114] text-zinc-400 transition-colors hover:border-white/20 hover:text-zinc-100 disabled:opacity-70"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-[#6EE7B7]' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onOpenPhone}
            title="Connect second phone (Wi-Fi QR / USB)"
            aria-label="Connect phone"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#111114] text-zinc-400 transition-colors hover:border-white/20 hover:text-zinc-100"
          >
            <Smartphone className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen desk mode (F)'}
            aria-label="Toggle fullscreen"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
              isFullscreen
                ? 'border-[#34D399]/30 bg-[#34D399]/10 text-[#6EE7B7]'
                : 'border-white/10 bg-[#111114] text-zinc-400 hover:border-white/20 hover:text-zinc-100'
            }`}
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={onOpenShare}
            title="Share 1:1 PNG card"
            aria-label="Share card"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#111114] text-zinc-400 transition-colors hover:border-white/20 hover:text-zinc-100"
          >
            <Share2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            title="Settings"
            aria-label="Open settings"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#111114] text-zinc-400 transition-colors hover:border-white/20 hover:text-zinc-100"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
