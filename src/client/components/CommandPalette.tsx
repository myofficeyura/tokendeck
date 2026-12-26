import { useEffect, useRef, useState } from 'react';
import { Eye, Maximize2, RefreshCw, Search, Settings, Share2, Smartphone, Sparkles } from 'lucide-react';
import type { DashboardResponse, ProviderId } from '../../shared/types.js';
import { useDialogFocus } from '../lib/useDialogFocus.js';

interface CommandPaletteProps {
  data: DashboardResponse;
  showPhoneAction: boolean;
  onClose: () => void;
  onOpenProvider: (id: ProviderId) => void;
  onToggleDemo: () => void;
  onTogglePrivacy: () => void;
  onExportCard: () => void;
  onOpenPhone: () => void;
  onToggleFullscreen: () => void;
  onOpenSettings: () => void;
  onRescan: () => void;
}

export function CommandPalette({
  data,
  showPhoneAction,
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
  const listRef = useRef<HTMLDivElement>(null);
  const dialogRef = useDialogFocus();

  const items = [
    ...data.providers.map((p) => ({
      label: `Open ${p.name}`,
      group: 'Agents',
      icon: <Sparkles className="h-4 w-4 text-[#34D399]" />,
      action: () => onOpenProvider(p.id),
    })),
    {
      label: data.mode === 'demo' ? 'Switch to Live Mode' : 'Switch to Demo Mode',
      group: 'Actions',
      icon: <Sparkles className="h-4 w-4 text-zinc-400" />,
      action: onToggleDemo,
    },
    {
      label: data.settings.privacyShield ? 'Show Balances' : 'Blur Balances',
      group: 'Actions',
      icon: <Eye className="h-4 w-4 text-[#FBBF24]" />,
      action: onTogglePrivacy,
    },
    ...(showPhoneAction
      ? [
          {
            label: 'Connect Second Phone (Wi-Fi / USB)',
            group: 'Actions',
            icon: <Smartphone className="h-4 w-4 text-[#34D399]" />,
            action: onOpenPhone,
          },
        ]
      : []),
    {
      label: 'Toggle Fullscreen Desk Mode',
      group: 'Actions',
      icon: <Maximize2 className="h-4 w-4 text-zinc-300" />,
      action: onToggleFullscreen,
    },
    {
      label: 'Share PNG Card',
      group: 'Actions',
      icon: <Share2 className="h-4 w-4 text-zinc-300" />,
      action: onExportCard,
    },
    {
      label: 'Refresh Live Quotas',
      group: 'Actions',
      icon: <RefreshCw className="h-4 w-4 text-zinc-300" />,
      action: onRescan,
    },
    {
      label: 'Open Settings',
      group: 'Actions',
      icon: <Settings className="h-4 w-4 text-zinc-300" />,
      action: onOpenSettings,
    },
  ];

  const q = query.trim().toLowerCase();
  const filtered = items.filter((i) => `${i.label}\n${i.group}`.toLowerCase().includes(q));

  useEffect(() => {
    listRef.current?.children[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const run = (item: (typeof items)[number]) => {
    onClose();
    item.action();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 px-4 pt-[14vh] backdrop-blur-[2px]"
      onKeyDown={(e) => {
        if (filtered.length === 0) return;
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setActiveIndex((activeIndex + 1) % filtered.length);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setActiveIndex((activeIndex - 1 + filtered.length) % filtered.length);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          run(filtered[activeIndex]);
        }
      }}
    >
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        tabIndex={-1}
        className="relative z-10 w-full max-w-md overflow-hidden rounded-2xl border border-white/12 bg-[#111114] shadow-2xl outline-none"
      >
        <div className="flex items-center gap-2.5 border-b border-white/8 px-4 py-3">
          <Search className="h-4 w-4 text-zinc-500" />
          <input
            autoFocus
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
        <div ref={listRef} className="max-h-72 overflow-y-auto p-1.5">
          {filtered.map((item, idx) => (
            <button
              key={item.label}
              type="button"
              onMouseEnter={() => setActiveIndex(idx)}
              onFocus={() => setActiveIndex(idx)}
              onClick={() => run(item)}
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
