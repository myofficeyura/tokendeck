import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Eye,
  FolderSearch,
  RefreshCw,
  Search,
  Settings,
  Share2,
  Sliders,
  Sparkles,
} from 'lucide-react';
import type { DisplayMode, ProviderView } from '../../shared/types.js';

interface CommandItem {
  id: string;
  label: string;
  group: string;
  hint?: string;
  icon: React.ReactNode;
  action: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  providers: ProviderView[];
  mode: 'live' | 'demo';
  detailedMode: boolean;
  privacyShield: boolean;
  onClose: () => void;
  onSyncProvider: (provider: ProviderView) => void;
  onToggleDetailed: () => void;
  onToggleDemo: () => void;
  onTogglePrivacy: () => void;
  onDisplayMode: (mode: DisplayMode) => void;
  onExportCard: () => void;
  onInspectPaths: () => void;
  onOpenSettings: () => void;
  onRescan: () => void;
}

export function CommandPalette({
  open,
  providers,
  mode,
  detailedMode,
  privacyShield,
  onClose,
  onSyncProvider,
  onToggleDetailed,
  onToggleDemo,
  onTogglePrivacy,
  onDisplayMode,
  onExportCard,
  onInspectPaths,
  onOpenSettings,
  onRescan,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const items = useMemo<CommandItem[]>(() => {
    const base: CommandItem[] = [
      {
        id: 'toggle-detailed',
        label: detailedMode ? 'Switch to Simple Mode (Numbers Only)' : 'Switch to Detailed Mode',
        group: 'Quick Actions',
        icon: <Sliders className="h-4 w-4 text-[#34D399]" />,
        action: onToggleDetailed,
      },
      {
        id: 'toggle-demo',
        label: mode === 'demo' ? 'Switch to Live Local Mode' : 'Switch to Demo Mode',
        group: 'Quick Actions',
        icon: <Sparkles className="h-4 w-4 text-[#34D399]" />,
        action: onToggleDemo,
      },
      {
        id: 'toggle-privacy',
        label: privacyShield ? 'Disable Privacy Shield (Unblur)' : 'Enable Privacy Shield (Blur $)',
        group: 'Quick Actions',
        icon: <Eye className="h-4 w-4 text-[#FBBF24]" />,
        action: onTogglePrivacy,
      },
      {
        id: 'export-card',
        label: 'Export Shareable PNG Usage Card',
        group: 'Quick Actions',
        icon: <Share2 className="h-4 w-4 text-zinc-300" />,
        action: onExportCard,
      },
      {
        id: 'inspect-paths',
        label: 'Inspect Detected Local Log Paths',
        group: 'Quick Actions',
        icon: <FolderSearch className="h-4 w-4 text-zinc-300" />,
        action: onInspectPaths,
      },
      {
        id: 'rescan',
        label: 'Rescan Local Session Logs',
        group: 'Quick Actions',
        icon: <RefreshCw className="h-4 w-4 text-zinc-300" />,
        action: onRescan,
      },
      {
        id: 'settings',
        label: 'Open Settings & Routing Rules',
        group: 'Quick Actions',
        icon: <Settings className="h-4 w-4 text-zinc-300" />,
        action: onOpenSettings,
      },
      ...providers.map((p) => ({
        id: `sync-${p.id}`,
        label: `Quick Manual Sync · ${p.name}`,
        group: 'Sync Pool',
        hint: p.poolTag,
        icon: <Sliders className="h-4 w-4 text-zinc-400" />,
        action: () => onSyncProvider(p),
      })),
      {
        id: 'mode-both',
        label: 'Display Mode: Both ($ left · %)',
        group: 'View',
        icon: <Eye className="h-4 w-4 text-zinc-400" />,
        action: () => onDisplayMode('both'),
      },
      {
        id: 'mode-percent',
        label: 'Display Mode: Percentage Only',
        group: 'View',
        icon: <Eye className="h-4 w-4 text-zinc-400" />,
        action: () => onDisplayMode('percent'),
      },
      {
        id: 'mode-dollars',
        label: 'Display Mode: Dollar Balance Only',
        group: 'View',
        icon: <Eye className="h-4 w-4 text-zinc-400" />,
        action: () => onDisplayMode('dollars'),
      },
      {
        id: 'mode-compact',
        label: 'Display Mode: Compact (Slim Bars)',
        group: 'View',
        icon: <Eye className="h-4 w-4 text-zinc-400" />,
        action: () => onDisplayMode('compact'),
      },
    ];
    return base;
  }, [
    providers,
    mode,
    detailedMode,
    privacyShield,
    onToggleDetailed,
    onToggleDemo,
    onTogglePrivacy,
    onDisplayMode,
    onExportCard,
    onInspectPaths,
    onOpenSettings,
    onRescan,
    onSyncProvider,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        i.group.toLowerCase().includes(q) ||
        (i.hint?.toLowerCase().includes(q) ?? false),
    );
  }, [items, query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    setTimeout(() => inputRef.current?.focus(), 20);
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0,
      );
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      const target = filtered[activeIndex];
      onClose();
      target.action();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 px-4 pt-[12vh] backdrop-blur-[2px]"
      onKeyDown={handleKeyDown}
    >
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="relative z-10 w-full max-w-lg overflow-hidden rounded-xl border border-white/12 bg-[#111114] shadow-2xl"
      >
        <div className="flex items-center gap-2.5 border-b border-white/8 px-4 py-3">
          <Search className="h-4 w-4 text-zinc-500" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command or provider…"
            className="w-full bg-transparent text-sm text-zinc-100 placeholder-zinc-500 outline-none"
          />
          <kbd className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
            Esc
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-zinc-500">No matching commands.</p>
          ) : (
            filtered.map((item, idx) => {
              const active = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onClose();
                    item.action();
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition-colors ${
                    active ? 'bg-white/[0.09] text-zinc-50' : 'text-zinc-300'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    {item.icon}
                    <span className="text-xs font-medium">{item.label}</span>
                  </div>
                  <span className="font-mono text-[10px] text-zinc-500">
                    {item.hint ?? item.group}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
