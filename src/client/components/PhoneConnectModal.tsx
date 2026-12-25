import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  RefreshCw,
  Smartphone,
  Usb,
  Wifi,
  X,
} from 'lucide-react';
import type { PhoneBridgeStatus } from '../../shared/types.js';
import { connectUsbPhone, fetchPhoneStatus, setLanEnabled } from '../lib/api.js';

type TabId = 'wifi' | 'usb';

interface PhoneConnectModalProps {
  open: boolean;
  onClose: () => void;
  onEnterFullscreen: () => void;
}

export function PhoneConnectModal({
  open,
  onClose,
  onEnterFullscreen,
}: PhoneConnectModalProps) {
  const [tab, setTab] = useState<TabId>('wifi');
  const [status, setStatus] = useState<PhoneBridgeStatus | null>(null);
  const [isRemoteCompanion, setIsRemoteCompanion] = useState(false);
  const [loading, setLoading] = useState(false);
  const [togglingLan, setTogglingLan] = useState(false);
  const [connectingUsb, setConnectingUsb] = useState(false);
  const [usbFeedback, setUsbFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [selectedUrlIdx, setSelectedUrlIdx] = useState(0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const qrCanvasRef = useRef<HTMLCanvasElement>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchPhoneStatus();
      if (res.forbidden) {
        setIsRemoteCompanion(true);
        setStatus(null);
      } else {
        setIsRemoteCompanion(false);
        setStatus(res.status);
        setSelectedUrlIdx(0);
      }
    } catch {
      // Keep previous state
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setUsbFeedback(null);
    setCopiedKey(null);
    void loadStatus();
  }, [open, loadStatus]);

  const activeLanUrl =
    status && status.lanUrls.length > 0
      ? status.lanUrls[Math.min(selectedUrlIdx, status.lanUrls.length - 1)]
      : null;

  useEffect(() => {
    if (!open || tab !== 'wifi' || !activeLanUrl || !qrCanvasRef.current) return;
    void QRCode.toCanvas(qrCanvasRef.current, activeLanUrl, {
      width: 196,
      margin: 2,
      color: {
        dark: '#09090B',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'M',
    });
  }, [open, tab, activeLanUrl]);

  if (!open) return null;

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleToggleLan = async (next: boolean) => {
    setTogglingLan(true);
    try {
      const updated = await setLanEnabled(next);
      setStatus(updated);
      setSelectedUrlIdx(0);
    } finally {
      setTogglingLan(false);
    }
  };

  const handleConnectUsb = async (serial?: string) => {
    setConnectingUsb(true);
    setUsbFeedback(null);
    try {
      const res = await connectUsbPhone({ serial, openOnPhone: true });
      setStatus(res.status);
      setUsbFeedback({ ok: res.ok, message: res.message });
    } catch (err) {
      setUsbFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'USB connection failed.',
      });
    } finally {
      setConnectingUsb(false);
    }
  };

  const port = status?.port ?? 3847;
  const adbCmd = `adb reverse tcp:${port} tcp:${port}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Connect Second Phone"
        className="relative z-10 flex w-full max-w-md flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#111114] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/8 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#34D399]/10 text-[#6EE7B7]">
              <Smartphone className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">Second Phone Desk Mode</h2>
              <p className="text-[11px] text-zinc-500">Read-only companion via Wi-Fi or USB</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close connect phone modal"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {isRemoteCompanion ? (
          <div className="space-y-4 p-5 text-center">
            <p className="text-sm font-medium text-zinc-100">
              Already connected as a companion screen
            </p>
            <p className="text-xs leading-relaxed text-zinc-400">
              Tap Fullscreen below (or use Add to Home Screen in your browser) to turn this phone
              into a dedicated always-on quota display.
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onEnterFullscreen();
              }}
              className="w-full rounded-xl bg-zinc-100 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-white"
            >
              Enter Fullscreen
            </button>
          </div>
        ) : (
          <>
            {/* Tabs */}
            <div className="grid grid-cols-2 gap-1 border-b border-white/8 bg-[#0D0D10] p-2">
              <button
                type="button"
                onClick={() => setTab('wifi')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition-colors ${
                  tab === 'wifi'
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
                }`}
              >
                <Wifi className="h-3.5 w-3.5" />
                <span>Wi-Fi / QR</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('usb')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition-colors ${
                  tab === 'usb'
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
                }`}
              >
                <Usb className="h-3.5 w-3.5" />
                <span>USB Cable</span>
              </button>
            </div>

            <div className="p-5">
              {tab === 'wifi' ? (
                <div className="space-y-4">
                  {/* Enable/Disable LAN Switch */}
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#0B0B0E] px-4 py-3">
                    <div>
                      <p className="text-xs font-semibold text-zinc-100">Wi-Fi Companion Access</p>
                      <p className="mt-0.5 text-[11px] text-zinc-500">
                        {status?.lanEnabled
                          ? 'Read-only on your local Wi-Fi network'
                          : 'Off — strictly 127.0.0.1 only'}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(status?.lanEnabled)}
                      disabled={togglingLan}
                      onClick={() => handleToggleLan(!status?.lanEnabled)}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                        status?.lanEnabled ? 'bg-[#34D399]' : 'bg-zinc-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-[#09090B] transition-transform ${
                          status?.lanEnabled ? 'translate-x-[18px]' : 'translate-x-[3px]'
                        }`}
                      />
                    </button>
                  </div>

                  {status?.lanEnabled && activeLanUrl ? (
                    <div className="flex flex-col items-center space-y-3">
                      <div className="rounded-2xl bg-white p-2.5 shadow-lg">
                        <canvas ref={qrCanvasRef} className="block h-[196px] w-[196px]" />
                      </div>

                      {status.lanUrls.length > 1 && (
                        <div className="flex flex-wrap justify-center gap-1.5">
                          {status.lanUrls.map((u, idx) => {
                            const host = u.replace(/^http:\/\//, '').split('/')[0];
                            return (
                              <button
                                key={u}
                                type="button"
                                onClick={() => setSelectedUrlIdx(idx)}
                                className={`rounded-md border px-2 py-0.5 font-mono text-[10px] ${
                                  idx === selectedUrlIdx
                                    ? 'border-[#34D399]/40 bg-[#34D399]/10 text-[#6EE7B7]'
                                    : 'border-white/10 bg-[#0B0B0E] text-zinc-400 hover:text-zinc-100'
                                }`}
                              >
                                {host}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex w-full items-center gap-2 rounded-xl border border-white/10 bg-[#0B0B0E] px-3 py-2">
                        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-zinc-200">
                          {activeLanUrl}
                        </span>
                        <button
                          type="button"
                          onClick={() => copyText(activeLanUrl, 'lan')}
                          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/10 bg-[#18181B] px-2 py-1 text-[10.5px] font-medium text-zinc-200 hover:bg-white/[0.08]"
                        >
                          {copiedKey === 'lan' ? (
                            <Check className="h-3 w-3 text-[#34D399]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedKey === 'lan' ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>

                      <p className="text-center text-[11px] leading-relaxed text-zinc-500">
                        Scan with your second phone, then tap{' '}
                        <span className="text-zinc-300">Add to Home Screen</span> for fullscreen desk mode.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3 rounded-xl border border-white/6 bg-[#0B0B0E]/60 p-4 text-center">
                      <p className="text-xs leading-relaxed text-zinc-400">
                        Enable read-only Wi-Fi access to generate a local QR code. Settings and
                        hooks remain locked to this PC.
                      </p>
                      <button
                        type="button"
                        disabled={togglingLan}
                        onClick={() => handleToggleLan(true)}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-60"
                      >
                        <Wifi className="h-3.5 w-3.5" />
                        <span>{togglingLan ? 'Enabling…' : 'Enable Wi-Fi Companion'}</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Detected ADB Devices */}
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-zinc-300">
                      Connected Android Devices
                    </span>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void loadStatus()}
                      className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#0B0B0E] px-2 py-1 text-[10.5px] text-zinc-400 hover:text-zinc-100"
                    >
                      <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
                      <span>Scan</span>
                    </button>
                  </div>

                  {!status?.adbAvailable ? (
                    <div className="rounded-xl border border-[#FBBF24]/25 bg-[#FBBF24]/8 p-3.5 text-xs text-[#FDE68A]">
                      ADB (`adb`) not found on this machine. Install Android Platform Tools or use
                      the Wi-Fi / QR tab.
                    </div>
                  ) : status.adbDevices.length === 0 ? (
                    <div className="rounded-xl border border-white/8 bg-[#0B0B0E] p-4 text-center text-xs leading-relaxed text-zinc-400">
                      No USB phone detected yet. Enable{' '}
                      <span className="text-zinc-200">USB Debugging</span> on your Android phone,
                      plug in a data cable, then hit Scan.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {status.adbDevices.map((d) => (
                        <div
                          key={d.serial}
                          className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#0B0B0E] px-3.5 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-zinc-100">
                              {d.model ?? d.serial}
                            </p>
                            <p className="font-mono text-[10px] text-zinc-500">
                              {d.serial} · {d.state}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={connectingUsb || d.state !== 'device'}
                            onClick={() => handleConnectUsb(d.serial)}
                            className="shrink-0 rounded-lg bg-zinc-100 px-3 py-1.5 text-[11px] font-semibold text-zinc-950 hover:bg-white disabled:opacity-50"
                          >
                            Connect
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={connectingUsb || !status?.adbAvailable}
                    onClick={() => handleConnectUsb()}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-zinc-100 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-50"
                  >
                    <Usb className="h-3.5 w-3.5" />
                    <span>
                      {connectingUsb ? 'Connecting…' : 'Connect USB & Open on Phone'}
                    </span>
                  </button>

                  {usbFeedback && (
                    <p
                      className={`rounded-xl border px-3 py-2 text-xs ${
                        usbFeedback.ok
                          ? 'border-[#34D399]/30 bg-[#34D399]/10 text-[#6EE7B7]'
                          : 'border-[#F87171]/30 bg-[#F87171]/10 text-[#FCA5A5]'
                      }`}
                    >
                      {usbFeedback.message}
                    </p>
                  )}

                  {/* Manual ADB fallback */}
                  <div className="flex items-center gap-2 rounded-xl border border-white/8 bg-[#0B0B0E] px-3 py-2">
                    <code className="min-w-0 flex-1 truncate font-mono text-[10.5px] text-zinc-400">
                      {adbCmd}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyText(adbCmd, 'adb')}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/10 bg-[#18181B] px-2 py-1 text-[10px] text-zinc-300 hover:bg-white/[0.08]"
                    >
                      {copiedKey === 'adb' ? (
                        <Check className="h-3 w-3 text-[#34D399]" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedKey === 'adb' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
