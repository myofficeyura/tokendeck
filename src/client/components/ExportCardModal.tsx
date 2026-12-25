import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, Eye, EyeOff, X } from 'lucide-react';
import type { DashboardResponse } from '../../shared/types.js';
import { type CardFormat, renderUsageCardToCanvas } from '../lib/exportCard.js';

interface ExportCardModalProps {
  open: boolean;
  data: DashboardResponse | null;
  defaultPrivacyShield: boolean;
  onClose: () => void;
}

export function ExportCardModal({
  open,
  data,
  defaultPrivacyShield,
  onClose,
}: ExportCardModalProps) {
  const [format, setFormat] = useState<CardFormat>('landscape');
  const [maskDollars, setMaskDollars] = useState(defaultPrivacyShield);
  const [copied, setCopied] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (open) {
      setMaskDollars(defaultPrivacyShield);
      setCopied(false);
    }
  }, [open, defaultPrivacyShield]);

  useEffect(() => {
    if (!open || !data || !canvasRef.current) return;
    renderUsageCardToCanvas(canvasRef.current, data, format, maskDollars);
  }, [open, data, format, maskDollars]);

  if (!open || !data) return null;

  const handleDownload = () => {
    if (!canvasRef.current) return;
    const link = document.createElement('a');
    link.download = `tokendeck-${format}-${new Date().toISOString().slice(0, 10)}.png`;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
  };

  const handleCopy = async () => {
    if (!canvasRef.current || !navigator.clipboard || typeof ClipboardItem === 'undefined') return;
    canvasRef.current.toBlob(async (blob) => {
      if (!blob) return;
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {
        // Ignore clipboard errors in restricted browsers
      }
    }, 'image/png');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Export shareable PNG usage card"
        className="relative z-10 flex w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-white/12 bg-[#111114]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">Shareable Usage Card</h2>
            <p className="text-[11px] text-zinc-500">
              Rendered 100% client-side · ready for X, LinkedIn, Instagram &amp; TikTok
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/6 bg-[#0D0D10] px-5 py-2.5">
          <div className="inline-flex rounded-lg border border-white/10 bg-[#111114] p-0.5">
            <button
              type="button"
              onClick={() => setFormat('landscape')}
              className={`rounded-md px-3 py-1 font-mono text-[11px] font-medium transition-colors ${
                format === 'landscape'
                  ? 'bg-zinc-100 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              1200×630 (X / LinkedIn)
            </button>
            <button
              type="button"
              onClick={() => setFormat('square')}
              className={`rounded-md px-3 py-1 font-mono text-[11px] font-medium transition-colors ${
                format === 'square'
                  ? 'bg-zinc-100 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              1080×1080 (IG / TikTok)
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMaskDollars((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
              maskDollars
                ? 'border-[#FBBF24]/30 bg-[#FBBF24]/10 text-[#FDE68A]'
                : 'border-white/10 bg-[#111114] text-zinc-300 hover:text-zinc-100'
            }`}
          >
            {maskDollars ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span>{maskDollars ? 'Dollars Masked' : 'Show Dollars'}</span>
          </button>
        </div>

        <div className="flex max-h-[60vh] items-center justify-center overflow-auto bg-[#09090B] p-5">
          <canvas
            ref={canvasRef}
            className={`rounded-lg border border-white/10 shadow-2xl ${
              format === 'square' ? 'max-h-[46vh] w-auto' : 'h-auto w-full max-w-2xl'
            }`}
          />
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-white/8 px-5 py-3.5">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#18181B] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-white/[0.08]"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#34D399]" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied PNG' : 'Copy Image'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-white"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download PNG</span>
          </button>
        </div>
      </div>
    </div>
  );
}
