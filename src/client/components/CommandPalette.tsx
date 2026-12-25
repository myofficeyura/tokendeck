import { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Maximize2, RefreshCw, Search, Settings, Share2, Smartphone, Sparkles } from 'lucide-react';
import type { ProviderView } from '../../shared/types.js';

interface CommandItem {
  id: string;
  label: string;
  group: string;
  icon: React.ReactNode;
  action: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  providers: ProviderView[];
  mode: 'live' | 'demo';
  privacyShield: boolean;
  showPhoneAction?: boolean;
  onClose: () => void;
  onOpenProvider: (provider: ProviderView) => void;
  onToggleDemo: () => void;
  onTogglePrivacy: () => void;
  onExportCard: () => void;
  onOpenPhone: () => void;
  onToggleFullscreen: () => void;
  onOpenSettings: () => void;
  onRescan: () => void;
}

export function CommandPalette({
  open,
  providers,
  mode,
  privacyShield,
  showPhoneAction = true,
  onClose,
  onOpenProvider,
  onToggleDemo,
  onTogglePrivacy,
  onExportCard,
  onOpenPhone,
  onToggleFullscreen,
  onOpenSettings,
  onRescan,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const items = useMemo<CommandItem[]>(
    () => [
      ...providers.map((p) => ({
        id: `open-${p.id}`,
        label: `Open ${p.name}`,
        group: 'Agents',
        icon: <Sparkles className="h-4 w-4 text-[#34D399]" />,
        action: () => onOpenProvider(p),
      })),
      {
        id: 'toggle-demo',
        label: mode === 'demo' ? 'Switch to Live Mode' : 'Switch to Demo Mode',
        group: 'Actions',
        icon: <Sparkles className="h-4 w-4 text-zinc-400" />,
        action: onToggleDemo,
      },
      {
        id: 'toggle-privacy',
        label: privacyShield ? 'Show Balances' : 'Blur Balances',
        group: 'Actions',
        icon: <Eye className="h-4 w-4 text-[#FBBF24]" />,
        action: onTogglePrivacy,
      },
      ...(showPhoneAction
        ? [
            {
              id: 'connect-phone',
              label: 'Connect Second Phone (Wi-Fi / USB)',
              group: 'Actions',
              icon: <Smartphone className="h-4 w-4 text-[#34D399]" />,
              action: onOpenPhone,
            },
          ]
        : []),
      {
        id: 'toggle-fullscreen',
        label: 'Toggle Fullscreen Desk Mode',
        group: 'Actions',
        icon: <Maximize2 className="h-4 w-4 text-zinc-300" />,
        action: onToggleFullscreen,
      },
      {
        id: 'export-card',
        label: 'Share PNG Card',
        group: 'Actions',
        icon: <Share2 className="h-4 w-4 text-zinc-300" />,
        action: onExportCard,
      },
      {
        id: 'rescan',
        label: 'Refresh Live Quotas',
        group: 'Actions',
        icon: <RefreshCw className="h-4 w-4 text-zinc-300" />,
        action: onRescan,
      },
      {
        id: 'settings',
        label: 'Open Settings',
        group: 'Actions',
        icon: <Settings className="h-4 w-4 text-zinc-300" />,
        action: onOpenSettings,
      },
    ],
    [providers, mode, privacyShield, showPhoneAction, onOpenProvider, onToggleDemo, onTogglePrivacy, onExportCard, onOpenPhone, onToggleFullscreen, onRescan, onOpenSettings],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((i) => i.label.toLowerCase().includes(q) || i.group.toLowerCase().includes(q));
  }, [items, query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    setTimeout(() => inputRef.current?.focus(), 20);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 px-4 pt-[14vh] backdrop-blur-[2px]"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          setActiveIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0));
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setActiveIndex((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
        } else if (e.key === 'Enter' && filtered[activeIndex]) {
          e.preventDefault();
          const t = filtered[activeIndex];
          onClose();
          t.action();
        }
      }}
    >
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-md overflow-hidden rounded-2xl border border-white/12 bg-[#111114] shadow-2xl">
        <div className="flex items-center gap-2.5 border-b border-white/8 px-4 py-3">
          <Search className="h-4 w-4 text-zinc-500" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Jump to agent or action…"
            className="w-full bg-transparent text-sm text-zinc-100 placeholder-zinc-500 outline-none"
          />
        </div>
        <div className="max-h-72 overflow-y-auto p-1.5">
          {filtered.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => {
                onClose();
                item.action();
              }}
              className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left ${
                idx === activeIndex ? 'bg-white/[0.09] text-zinc-50' : 'text-zinc-300'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {item.icon}
                <span className="text-xs font-medium">{item.label}</span>
              </div>
              <span className="font-mono text-[10px] text-zinc-500">{item.group}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
