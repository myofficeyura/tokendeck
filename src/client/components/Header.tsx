import {
  ChevronLeft,
  Eye,
  EyeOff,
  RefreshCw,
  Settings,
  Share2,
  Sparkles,
} from 'lucide-react';

interface HeaderProps {
  mode: 'live' | 'demo';
  privacyShield: boolean;
  isScanning: boolean;
  backLabel?: string | null;
  title?: string | null;
  onBack?: () => void;
  onToggleDemo: () => void;
  onTogglePrivacy: () => void;
  onRescan: () => void;
  onOpenShare: () => void;
  onOpenSettings: () => void;
}

export function Header({
  mode,
  privacyShield,
  isScanning,
  backLabel,
  title,
  onBack,
  onToggleDemo,
  onTogglePrivacy,
  onRescan,
  onOpenShare,
  onOpenSettings,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-white/8 bg-[#09090B]/92 backdrop-blur-md">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
        {/* Left: Brand or Nested Back Navigation */}
        <div className="flex min-w-0 items-center gap-2.5">
          {backLabel && onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-w-0 items-center gap-1 rounded-lg px-2 py-1 -ml-2 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-50"
            >
              <ChevronLeft className="h-4 w-4 shrink-0 text-zinc-400" />
              <span className="truncate">{backLabel}</span>
            </button>
          ) : (
            <div className="flex items-center gap-2.5">
              <span className="h-2.5 w-2.5 rounded-[3px] bg-[#34D399]" aria-hidden="true" />
              <span className="text-[15px] font-semibold tracking-tight text-zinc-50">
                tokendeck
              </span>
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
            onClick={onToggleDemo}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              mode === 'demo'
                ? 'border-[#34D399]/30 bg-[#34D399]/10 text-[#6EE7B7]'
                : 'border-white/10 bg-[#111114] text-zinc-300 hover:bg-white/[0.06]'
            }`}
            title="Toggle Demo Mode"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{mode === 'demo' ? 'Demo' : 'Demo'}</span>
          </button>

          <button
            type="button"
            onClick={onTogglePrivacy}
            title={privacyShield ? 'Show balances & paths' : 'Blur balances'}
            aria-label="Toggle privacy blur"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
              privacyShield
                ? 'border-[#FBBF24]/30 bg-[#FBBF24]/10 text-[#FDE68A]'
                : 'border-white/10 bg-[#111114] text-zinc-400 hover:text-zinc-100'
            }`}
          >
            {privacyShield ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={onRescan}
            disabled={isScanning}
            title="Refresh live quotas"
            aria-label="Refresh"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#111114] text-zinc-400 transition-colors hover:text-zinc-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onOpenShare}
            title="Share PNG card"
            aria-label="Share card"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#111114] text-zinc-400 transition-colors hover:text-zinc-100"
          >
            <Share2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            title="Settings"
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
