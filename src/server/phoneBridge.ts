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

function getLanIpv4Addresses(): string[] {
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

async function detectAdbStatus(): Promise<{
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

async function runAdbReverse(
  port: number,
  serial?: string,
): Promise<{ ok: boolean; message: string }> {
  const adb = await detectAdbStatus();
  if (!adb.adbAvailable) {
    return {
      ok: false,
      message: 'ADB not found. Install Android Platform Tools to use USB cable mode.',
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
    };
  }

  const targets = serial ? ready.filter((d) => d.serial === serial) : ready;
  if (targets.length === 0) {
    return {
      ok: false,
      message: 'Selected USB device is no longer connected.',
    };
  }

  let connected = 0;
  const errors: string[] = [];

  for (const device of targets) {
    try {
      await execFileAsync(getAdbBin(), ['-s', device.serial, 'reverse', `tcp:${port}`, `tcp:${port}`], {
        timeout: 4000,
        windowsHide: true,
      });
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
      connected++;
    } catch (err) {
      errors.push(
        `${device.model ?? device.serial}: ${err instanceof Error ? err.message : 'adb reverse failed'}`,
      );
    }
  }

  if (connected === 0) {
    return {
      ok: false,
      message: errors[0] ?? 'Failed to establish USB reverse tunnel.',
    };
  }

  return {
    ok: true,
    message: `USB connected & opened on ${connected} phone${connected > 1 ? 's' : ''}.`,
  };
}

export class PhoneBridgeManager {
  private lan: Array<{ ip: string; server: http.Server }> = [];
  private lanChange: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly app: Express,
    private readonly port: number,
  ) {}

  /** Changes run one at a time: overlapping ones would lose track of an open LAN port. */
  async setLan(enabled: boolean): Promise<PhoneBridgeStatus> {
    const change = this.lanChange.then(() => (enabled ? this.openLan() : this.closeLan()));
    this.lanChange = change.catch(() => {});
    await change;
    return this.getStatus();
  }

  private async openLan(): Promise<void> {
    if (this.lan.length > 0) return;
    for (const ip of getLanIpv4Addresses()) {
      const server = http.createServer(this.app);
      const opened = await new Promise<boolean>((resolve) => {
        server.on('error', () => resolve(false));
        server.listen(this.port, ip, () => resolve(true));
      });
      if (opened) this.lan.push({ ip, server });
    }
  }

  private async closeLan(): Promise<void> {
    const open = this.lan;
    this.lan = [];
    await Promise.all(
      open.map(
        ({ server }) =>
          new Promise((resolve) => {
            server.close(resolve);
            // Open event streams would otherwise keep serving the phone
            server.closeAllConnections();
          }),
      ),
    );
  }

  async connectUsb(
    serial?: string,
  ): Promise<{ ok: boolean; message: string; status: PhoneBridgeStatus }> {
    const result = await runAdbReverse(this.port, serial);
    return { ...result, status: await this.getStatus() };
  }

  async getStatus(): Promise<PhoneBridgeStatus> {
    const adb = await detectAdbStatus();
    return {
      port: this.port,
      lanEnabled: this.lan.length > 0,
      lanUrls: this.lan.map(({ ip }) => `http://${ip}:${this.port}/?desk=1`),
      adbAvailable: adb.adbAvailable,
      adbDevices: adb.devices,
    };
  }
}
