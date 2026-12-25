import { execFile } from 'node:child_process';
import http from 'node:http';
import os from 'node:os';
import { promisify } from 'node:util';
import type { Express } from 'express';
import type { AdbDevice, PhoneBridgeStatus } from '../shared/types.js';

const execFileAsync = promisify(execFile);

function ipPriority(name: string, ip: string): number {
  const lower = name.toLowerCase();
  const isVirtual = /vethernet|wsl|docker|virtualbox|vmware|hyper-v|loopback|bridge/.test(lower);
  const isTailscale = /tailscale/.test(lower) || ip.startsWith('100.');
  if (isVirtual) return 4;
  if (isTailscale) return 3;
  if (ip.startsWith('192.168.')) return 0;
  if (ip.startsWith('10.')) return 1;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
  return 3;
}

export function getLanIpv4Addresses(): string[] {
  const nets = os.networkInterfaces();
  const candidates: Array<{ ip: string; priority: number }> = [];
  const seen = new Set<string>();

  for (const [name, list] of Object.entries(nets)) {
    if (!list) continue;
    for (const info of list) {
      if (info.family !== 'IPv4' || info.internal) continue;
      if (info.address.startsWith('169.254.')) continue;
      if (seen.has(info.address)) continue;
      seen.add(info.address);
      candidates.push({ ip: info.address, priority: ipPriority(name, info.address) });
    }
  }

  candidates.sort((a, b) => a.priority - b.priority || a.ip.localeCompare(b.ip));
  return candidates.map((c) => c.ip);
}

function getAdbBin(): string {
  return process.platform === 'win32' ? 'adb.exe' : 'adb';
}

export async function detectAdbStatus(): Promise<{
  adbAvailable: boolean;
  devices: AdbDevice[];
}> {
  try {
    const { stdout } = await execFileAsync(getAdbBin(), ['devices', '-l'], {
      timeout: 3000,
      windowsHide: true,
    });
    const devices: AdbDevice[] = [];
    for (const rawLine of stdout.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('List of devices') || line.startsWith('*')) continue;
      const parts = line.split(/\s+/);
      if (parts.length < 2) continue;
      const serial = parts[0];
      const state = parts[1];
      const modelToken = parts.find((p) => p.startsWith('model:'));
      const model = modelToken ? modelToken.slice('model:'.length).replace(/_/g, ' ') : null;
      devices.push({ serial, state, model });
    }
    return { adbAvailable: true, devices };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      return { adbAvailable: false, devices: [] };
    }
    return { adbAvailable: true, devices: [] };
  }
}

export async function runAdbReverse(
  port: number,
  opts?: { serial?: string; openOnPhone?: boolean },
): Promise<{ ok: boolean; message: string; connectedSerials: string[] }> {
  const adb = await detectAdbStatus();
  if (!adb.adbAvailable) {
    return {
      ok: false,
      message: 'ADB not found. Install Android Platform Tools to use USB cable mode.',
      connectedSerials: [],
    };
  }

  const ready = adb.devices.filter((d) => d.state === 'device');
  const unauthorized = adb.devices.filter((d) => d.state === 'unauthorized');
  if (ready.length === 0) {
    return {
      ok: false,
      message:
        unauthorized.length > 0
          ? 'Phone detected, but USB debugging is not authorized yet. Tap Allow on your phone.'
          : 'No Android phone detected over USB. Enable USB debugging and plug in a data cable.',
      connectedSerials: [],
    };
  }

  const targets = opts?.serial ? ready.filter((d) => d.serial === opts.serial) : ready;
  if (targets.length === 0) {
    return {
      ok: false,
      message: 'Selected USB device is no longer connected.',
      connectedSerials: [],
    };
  }

  const connectedSerials: string[] = [];
  const errors: string[] = [];

  for (const device of targets) {
    try {
      await execFileAsync(getAdbBin(), ['-s', device.serial, 'reverse', `tcp:${port}`, `tcp:${port}`], {
        timeout: 4000,
        windowsHide: true,
      });
      if (opts?.openOnPhone) {
        await execFileAsync(
          getAdbBin(),
          [
            '-s',
            device.serial,
            'shell',
            'am',
            'start',
            '-a',
            'android.intent.action.VIEW',
            '-d',
            `http://localhost:${port}/?desk=1`,
          ],
          { timeout: 4000, windowsHide: true },
        ).catch(() => {});
      }
      connectedSerials.push(device.serial);
    } catch (err) {
      errors.push(
        `${device.model ?? device.serial}: ${err instanceof Error ? err.message : 'adb reverse failed'}`,
      );
    }
  }

  if (connectedSerials.length === 0) {
    return {
      ok: false,
      message: errors[0] ?? 'Failed to establish USB reverse tunnel.',
      connectedSerials: [],
    };
  }

  return {
    ok: true,
    message: opts?.openOnPhone
      ? `USB connected & opened on ${connectedSerials.length} phone${connectedSerials.length > 1 ? 's' : ''}.`
      : `USB reverse tunnel active on tcp:${port}.`,
    connectedSerials,
  };
}

export class PhoneBridgeManager {
  private readonly app: Express;
  private readonly port: number;
  private lanServers: http.Server[] = [];
  private lanIps: string[] = [];
  private usbReversed = false;

  constructor(app: Express, port: number) {
    this.app = app;
    this.port = port;
  }

  getLanUrls(): string[] {
    return this.lanIps.map((ip) => `http://${ip}:${this.port}/?desk=1`);
  }

  async enableLan(): Promise<PhoneBridgeStatus> {
    if (this.lanServers.length > 0) {
      return this.getStatus();
    }

    const ips = getLanIpv4Addresses();
    const openedServers: http.Server[] = [];
    const openedIps: string[] = [];

    for (const ip of ips) {
      const srv = await new Promise<http.Server | null>((resolve) => {
        const s = http.createServer(this.app);
        const onError = () => {
          s.close();
          resolve(null);
        };
        s.once('error', onError);
        s.listen(this.port, ip, () => {
          s.removeListener('error', onError);
          resolve(s);
        });
      });
      if (srv) {
        openedServers.push(srv);
        openedIps.push(ip);
      }
    }

    this.lanServers = openedServers;
    this.lanIps = openedIps;
    return this.getStatus();
  }

  async disableLan(): Promise<PhoneBridgeStatus> {
    const toClose = this.lanServers;
    this.lanServers = [];
    this.lanIps = [];
    await Promise.all(
      toClose.map(
        (srv) =>
          new Promise<void>((resolve) => {
            srv.close(() => resolve());
            setTimeout(resolve, 600).unref();
          }),
      ),
    );
    return this.getStatus();
  }

  async connectUsb(opts?: {
    serial?: string;
    openOnPhone?: boolean;
  }): Promise<{ ok: boolean; message: string; status: PhoneBridgeStatus }> {
    const res = await runAdbReverse(this.port, opts);
    if (res.ok) {
      this.usbReversed = true;
    }
    const status = await this.getStatus();
    return { ok: res.ok, message: res.message, status };
  }

  async getStatus(): Promise<PhoneBridgeStatus> {
    const adb = await detectAdbStatus();
    if (adb.devices.every((d) => d.state !== 'device')) {
      this.usbReversed = false;
    }
    return {
      port: this.port,
      lanEnabled: this.lanServers.length > 0,
      lanUrls: this.getLanUrls(),
      adbAvailable: adb.adbAvailable,
      adbDevices: adb.devices,
      usbReversed: this.usbReversed,
      usbUrl: `http://localhost:${this.port}/?desk=1`,
    };
  }

  async closeAll(): Promise<void> {
    await this.disableLan();
  }
}
