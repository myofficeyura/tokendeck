import { exec } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { DATA_DIR, writeFileAtomic } from '../store.js';

const execAsync = promisify(exec);

/** Where the Claude Code and Antigravity installers put their CLIs, which is not always on PATH. */
const CLI_DIRS = ['.local', '.gemini'].map((dir) => path.join(os.homedir(), dir, 'bin'));

/** Goes through the shell because npm installs a CLI on Windows as a .cmd file. Constant commands only. */
export async function runCli(command: string, input = ''): Promise<string> {
  // An empty working folder of our own, so no project's settings (or planted executable) is picked up
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const run = execAsync(command, {
    cwd: DATA_DIR,
    env: { ...process.env, PATH: [process.env.PATH, ...CLI_DIRS].join(path.delimiter) },
    timeout: 30_000,
    windowsHide: true,
    maxBuffer: 2 * 1024 * 1024,
  });
  // A CLI that is missing or quits early closes the pipe; the exit code reports that
  run.child.stdin?.on('error', () => {});
  run.child.stdin?.end(input);
  return (await run).stdout;
}

const pollers: Array<CliPoller<unknown>> = [];
let settledListener: (() => void) | null = null;

/** Keeps the last limits an agent's official CLI reported, with the time it reported them. */
export class CliPoller<T> {
  latest: { data: T; fetchedAt: number } | null = null;
  refreshing = false;
  private readonly cacheFile: string;
  private lastAttemptMs = 0;

  constructor(
    cacheName: string,
    private readonly staleMs: number,
    /** Resolves to null when the CLI has no limits to report */
    private readonly fetchLimits: () => Promise<T | null>,
  ) {
    this.cacheFile = path.join(DATA_DIR, cacheName);
    try {
      const cached = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8'));
      if (cached.data && Number.isFinite(cached.fetchedAt)) this.latest = cached;
    } catch {
      // Missing or corrupted cache
    }
    pollers.push(this);
  }

  /** Runs in the background: a CLI takes seconds, so scans use the last known values meanwhile. */
  refresh(force = false): void {
    if (this.refreshing || (!force && Date.now() - this.lastAttemptMs < this.staleMs)) return;

    this.refreshing = true;
    this.lastAttemptMs = Date.now();
    void this.fetchLimits()
      .then((data) => {
        if (!data) return;
        this.latest = { data, fetchedAt: Date.now() };
        void writeFileAtomic(this.cacheFile, JSON.stringify(this.latest)).catch(() => {});
      })
      .catch(() => {
        // Not installed, signed out or timed out: keep the last known values, which carry their age
      })
      .finally(() => {
        this.refreshing = false;
        settledListener?.();
      });
  }
}

export function isAnyCliRefreshing(): boolean {
  return pollers.some((p) => p.refreshing);
}

export function refreshAllClis(): void {
  for (const poller of pollers) poller.refresh(true);
}

/** Called when a background refresh ends, whether or not it succeeded. */
export function onCliSettled(listener: () => void): void {
  settledListener = listener;
}
