import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  DailyActivity,
  LocalAdapterScanResult,
  ProviderAdapter,
  ProviderAdapterContext,
} from '../../shared/types.js';
import { addTokenBreakdown, emptyTokenBreakdown } from '../../shared/pricing.js';
import { DATA_DIR } from '../store.js';
import {
  getDiskCacheEntry,
  recordScannedFiles,
  setDiskCacheEntry,
  SIX_HOURS_MS,
  type DiskCacheEntry,
  type DiskDailyBucket,
} from './diskCache.js';
import {
  buildSortedDailyHistory,
  createEmptyDaily7d,
  FIVE_HOURS_MS,
  safeReadTextLines,
  SEVEN_DAYS_MS,
  toLocalDateKey,
} from './utils.js';

const execFileAsync = promisify(execFile);

const AGY_CACHE_FILE = path.join(DATA_DIR, 'agy_cache.json');
const AGY_STALE_MS = 45_000;

interface AgyBucket {
  id?: string;
  name?: string;
  window?: string;
  remaining_fraction?: number;
  reset_time?: string | null;
}

interface AgyGroup {
  name?: string;
  buckets?: AgyBucket[];
}

interface AgyUsageOutput {
  status?: string;
  command?: {
    data?: {
      groups?: AgyGroup[];
    };
  };
}

export interface AgyLiveUsage {
  subQuotas: Array<{
    id: string;
    label: string;
    usedPercent: number | null;
    resetsAt: string | null;
    weeklyUsedPercent: number | null;
    weeklyResetsAt: string | null;
  }>;
  maxWeeklyUsed: number | null;
  maxWeeklyReset: string | null;
  fetchedAt: number;
}

interface AntigravitySnapshotFile {
  gemini?: { usedPercent?: number; resetsAt?: string | null };
  claudeGpt?: { usedPercent?: number; resetsAt?: string | null };
  weeklyUsedPercent?: number | null;
  creditsUsd?: number | null;
}

interface TranscriptEvent {
  ts: number;
  model: string;
  input: number;
  cacheRead: number;
  output: number;
  total: number;
}

interface CachedTranscript {
  mtimeMs: number;
  size: number;
  events: TranscriptEvent[];
  summary: DiskCacheEntry;
}

const transcriptCache = new Map<string, CachedTranscript>();

let cachedAgyLive: AgyLiveUsage | null = null;
let agyCacheLoaded = false;
let agyInFlight: Promise<void> | null = null;
let agyLastFetchMs = 0;
const agyListeners = new Set<() => void>();

function loadAgyCacheFromDisk(): void {
  if (agyCacheLoaded) return;
  agyCacheLoaded = true;
  try {
    if (!fs.existsSync(AGY_CACHE_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(AGY_CACHE_FILE, 'utf8')) as Partial<AgyLiveUsage>;
    if (raw && Array.isArray(raw.subQuotas) && raw.subQuotas.length > 0) {
      cachedAgyLive = {
        subQuotas: raw.subQuotas,
        maxWeeklyUsed: typeof raw.maxWeeklyUsed === 'number' ? raw.maxWeeklyUsed : null,
        maxWeeklyReset: raw.maxWeeklyReset ?? null,
        fetchedAt: typeof raw.fetchedAt === 'number' ? raw.fetchedAt : 0,
      };
      agyLastFetchMs = cachedAgyLive.fetchedAt;
    }
  } catch {
    // Ignore corrupted cache
  }
}

async function saveAgyCacheToDisk(data: AgyLiveUsage): Promise<void> {
  try {
    await fs.promises.mkdir(DATA_DIR, { recursive: true });
    const tmpFile = `${AGY_CACHE_FILE}.tmp`;
    await fs.promises.writeFile(tmpFile, JSON.stringify(data), 'utf8');
    try {
      await fs.promises.rename(tmpFile, AGY_CACHE_FILE);
    } catch {
      await fs.promises.writeFile(AGY_CACHE_FILE, JSON.stringify(data), 'utf8');
      await fs.promises.unlink(tmpFile).catch(() => {});
    }
  } catch {
    // Ignore write failures
  }
}

export function isAgyRefreshing(): boolean {
  return agyInFlight !== null;
}

export function onAgyUpdated(listener: () => void): void {
  agyListeners.add(listener);
}

export function triggerAgyRefresh(force = false): void {
  loadAgyCacheFromDisk();
  if (agyInFlight !== null) return;
  if (!force && cachedAgyLive && Date.now() - agyLastFetchMs < AGY_STALE_MS) return;

  agyInFlight = (async () => {
    try {
      const fresh = await fetchAgyUsage();
      if (fresh) {
        cachedAgyLive = fresh;
        agyLastFetchMs = fresh.fetchedAt;
        await saveAgyCacheToDisk(fresh);
        for (const listener of agyListeners) {
          try {
            listener();
          } catch {
            // Keep notifying other listeners
          }
        }
      } else {
        // Back off briefly if CLI is unavailable so we don't spam spawns
        agyLastFetchMs = Date.now() - (AGY_STALE_MS - 15_000);
      }
    } finally {
      agyInFlight = null;
    }
  })();
}

function buildTranscriptDiskSummary(
  mtimeMs: number,
  size: number,
  convId: string,
  events: TranscriptEvent[],
): DiskCacheEntry {
  const tokensLifetime = emptyTokenBreakdown();
  const daily: Record<string, DiskDailyBucket> = {};
  const models: Record<string, number> = {};
  let firstTs: number | null = null;
  let lastTs: number | null = null;

  for (const ev of events) {
    if (firstTs === null || ev.ts < firstTs) firstTs = ev.ts;
    if (lastTs === null || ev.ts > lastTs) lastTs = ev.ts;

    addTokenBreakdown(tokensLifetime, {
      input: ev.input,
      cacheRead: ev.cacheRead,
      output: ev.output,
      cacheWrite: 0,
      total: ev.total,
    });
    models[ev.model] = (models[ev.model] ?? 0) + ev.total;

    const dateKey = toLocalDateKey(ev.ts);
    let bucket = daily[dateKey];
    if (!bucket) {
      bucket = { tokens: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
      daily[dateKey] = bucket;
    }
    bucket.tokens += ev.total;
    bucket.input += ev.input;
    bucket.output += ev.output;
    bucket.cacheRead += ev.cacheRead;
  }

  return {
    mtimeMs,
    size,
    provider: 'antigravity',
    sessionId: convId,
    firstTs,
    lastTs,
    tokensLifetime,
    daily,
    models,
  };
}

function parseTranscript(file: string, st: fs.Stats, convId: string): CachedTranscript {
  const cached = transcriptCache.get(file);
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
    return cached;
  }

  const lines = safeReadTextLines(file, 24 * 1024 * 1024);
  const events: TranscriptEvent[] = [];
  for (const line of lines) {
    if (!line || !line.includes('"input_tokens"')) continue;
    let o: {
      created_at?: string;
      model?: string;
      input_tokens?: number;
      cache_read_tokens?: number;
      output_tokens?: number;
    };
    try {
      o = JSON.parse(line);
    } catch {
      continue;
    }
    const input = Math.max(0, o.input_tokens ?? 0);
    const cacheRead = Math.max(0, o.cache_read_tokens ?? 0);
    const output = Math.max(0, o.output_tokens ?? 0);
    const total = input + cacheRead + output;
    if (total === 0) continue;

    const ts = o.created_at ? Date.parse(o.created_at) : st.mtimeMs;
    if (!Number.isFinite(ts)) continue;
    events.push({
      ts,
      model: o.model ?? 'gemini',
      input,
      cacheRead,
      output,
      total,
    });
  }

  const summary = buildTranscriptDiskSummary(st.mtimeMs, st.size, convId, events);
  const entry: CachedTranscript = { mtimeMs: st.mtimeMs, size: st.size, events, summary };
  transcriptCache.set(file, entry);
  return entry;
}

function fractionToUsedPercent(fraction: number | undefined): number | null {
  if (typeof fraction !== 'number' || !Number.isFinite(fraction)) return null;
  return Math.min(100, Math.max(0, Math.round((1 - fraction) * 100)));
}

async function fetchAgyUsage(): Promise<AgyLiveUsage | null> {
  const bin = process.platform === 'win32' ? 'agy.exe' : 'agy';
  try {
    const { stdout } = await execFileAsync(bin, ['usage', '--json'], {
      timeout: 8000,
      windowsHide: true,
      maxBuffer: 2 * 1024 * 1024,
    });
    const parsed = JSON.parse(stdout) as AgyUsageOutput;
    const groups = parsed?.command?.data?.groups;
    if (!Array.isArray(groups) || groups.length === 0) return null;

    const subQuotas: AgyLiveUsage['subQuotas'] = [];
    let maxWeeklyUsed: number | null = null;
    let maxWeeklyReset: string | null = null;

    for (const group of groups) {
      const name = group.name ?? '';
      const isGemini = /gemini/i.test(name);
      const isClaudeGpt = /claude|gpt/i.test(name);
      if (!isGemini && !isClaudeGpt) continue;

      const buckets = Array.isArray(group.buckets) ? group.buckets : [];
      const b5h = buckets.find((b) => b.window === '5h' || /five\s*hour|5h/i.test(b.name ?? ''));
      const bWk = buckets.find((b) => b.window === 'weekly' || /weekly/i.test(b.name ?? ''));

      const used5h = fractionToUsedPercent(b5h?.remaining_fraction);
      const usedWk = fractionToUsedPercent(bWk?.remaining_fraction);

      if (usedWk !== null && (maxWeeklyUsed === null || usedWk > maxWeeklyUsed)) {
        maxWeeklyUsed = usedWk;
        maxWeeklyReset = bWk?.reset_time ?? null;
      }

      subQuotas.push({
        id: isGemini ? 'gemini' : 'claude_gpt',
        label: isGemini ? 'Gemini Models' : 'Claude / GPT Models',
        usedPercent: used5h,
        resetsAt: b5h?.reset_time ?? null,
        weeklyUsedPercent: usedWk,
        weeklyResetsAt: bWk?.reset_time ?? null,
      });
    }

    if (subQuotas.length === 0) return null;
    subQuotas.sort((a, b) => (a.id === 'gemini' ? -1 : b.id === 'gemini' ? 1 : 0));
    return { subQuotas, maxWeeklyUsed, maxWeeklyReset, fetchedAt: Date.now() };
  } catch {
    return null;
  }
}

export class AntigravityAdapter implements ProviderAdapter {
  readonly id = 'antigravity' as const;
  readonly displayName = 'Antigravity';
  readonly poolType = 'independent' as const;
  readonly syncCapability = 'auto' as const;

  getDefaultPaths(): string[] {
    return [path.join(os.homedir(), '.gemini', 'antigravity')];
  }

  async scan(ctx: ProviderAdapterContext): Promise<LocalAdapterScanResult> {
    loadAgyCacheFromDisk();
    // Non-blocking SWR: NEVER await agy.exe inside scan()!
    triggerAgyRefresh(false);

    const defaultPaths = this.getDefaultPaths();
    const pathsChecked = ctx.customPath ? [ctx.customPath, ...defaultPaths] : defaultPaths;
    const baseDir =
      ctx.customPath && fs.existsSync(ctx.customPath) && fs.statSync(ctx.customPath).isDirectory()
        ? ctx.customPath
        : defaultPaths[0];
    const dirExists = fs.existsSync(baseDir);

    const daily7dMap = new Map(createEmptyDaily7d(ctx.nowMs).map((d) => [d.date, d]));
    const historyMap = new Map<string, DailyActivity>();
    const dailySessionSets = new Map<string, Set<string>>();
    const allSessions7d = new Set<string>();
    const allSessionsLifetime = new Set<string>();
    const modelCounts = new Map<string, number>();

    const tokens5h = emptyTokenBreakdown();
    const tokens7d = emptyTokenBreakdown();
    const tokensLifetime = emptyTokenBreakdown();
    const sparkline5h = new Array<number>(10).fill(0);
    const window5hStart = ctx.nowMs - FIVE_HOURS_MS;
    const window7dStart = ctx.nowMs - SEVEN_DAYS_MS;
    const window7dStartKey = toLocalDateKey(window7dStart);
    const oldFileCutoffMs = ctx.nowMs - SIX_HOURS_MS;
    const bucketMs = FIVE_HOURS_MS / 10;

    let itemsScanned = 0;
    let lastActivityMs: number | null = null;
    const scannedTranscripts: string[] = [];

    // 1. Scan real Antigravity transcript.jsonl files inside brain/<conversation-id>/.system_generated/logs/
    const brainDir = path.join(baseDir, 'brain');
    if (fs.existsSync(brainDir)) {
      try {
        for (const entry of fs.readdirSync(brainDir, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue;
          const convId = entry.name;
          allSessionsLifetime.add(convId);
          itemsScanned++;

          const convFolder = path.join(brainDir, convId);
          try {
            const fst = fs.statSync(convFolder);
            if (fst.mtimeMs >= window7dStart) allSessions7d.add(convId);
            const fallbackKey = toLocalDateKey(fst.mtimeMs);
            if (!dailySessionSets.has(fallbackKey)) dailySessionSets.set(fallbackKey, new Set());
            dailySessionSets.get(fallbackKey)!.add(convId);
            if (!historyMap.has(fallbackKey)) {
              historyMap.set(fallbackKey, { date: fallbackKey, tokens: 0, sessions: 0, apiValueUsd: 0 });
            }
            if (lastActivityMs === null || fst.mtimeMs > lastActivityMs) {
              lastActivityMs = fst.mtimeMs;
            }
          } catch {
            // Skip
          }

          const transcriptPath = path.join(convFolder, '.system_generated', 'logs', 'transcript.jsonl');
          let st: fs.Stats;
          try {
            st = fs.statSync(transcriptPath);
          } catch {
            continue;
          }
          scannedTranscripts.push(transcriptPath);

          if (st.mtimeMs < oldFileCutoffMs) {
            let summary = getDiskCacheEntry(transcriptPath, st.mtimeMs, st.size);
            if (!summary) {
              const parsed = parseTranscript(transcriptPath, st, convId);
              summary = parsed.summary;
              setDiskCacheEntry(transcriptPath, summary);
            }

            addTokenBreakdown(tokensLifetime, summary.tokensLifetime);
            for (const [model, count] of Object.entries(summary.models)) {
              modelCounts.set(model, (modelCounts.get(model) ?? 0) + count);
            }

            for (const [dateKey, bucket] of Object.entries(summary.daily)) {
              let histDay = historyMap.get(dateKey);
              if (!histDay) {
                histDay = { date: dateKey, tokens: 0, sessions: 0, apiValueUsd: 0 };
                historyMap.set(dateKey, histDay);
              }
              histDay.tokens += bucket.tokens;

              if (!dailySessionSets.has(dateKey)) dailySessionSets.set(dateKey, new Set());
              dailySessionSets.get(dateKey)!.add(convId);

              const day7 = daily7dMap.get(dateKey);
              if (day7) day7.tokens += bucket.tokens;

              if (dateKey >= window7dStartKey) {
                allSessions7d.add(convId);
                addTokenBreakdown(tokens7d, {
                  input: bucket.input,
                  cacheRead: bucket.cacheRead,
                  output: bucket.output,
                  cacheWrite: 0,
                  total: bucket.tokens,
                });
              }
            }

            if (summary.lastTs !== null && (lastActivityMs === null || summary.lastTs > lastActivityMs)) {
              lastActivityMs = summary.lastTs;
            }
            continue;
          }

          const { events } = parseTranscript(transcriptPath, st, convId);
          for (const ev of events) {
            const dateKey = toLocalDateKey(ev.ts);
            let histDay = historyMap.get(dateKey);
            if (!histDay) {
              histDay = { date: dateKey, tokens: 0, sessions: 0, apiValueUsd: 0 };
              historyMap.set(dateKey, histDay);
            }
            histDay.tokens += ev.total;

            if (!dailySessionSets.has(dateKey)) dailySessionSets.set(dateKey, new Set());
            dailySessionSets.get(dateKey)!.add(convId);

            addTokenBreakdown(tokensLifetime, {
              input: ev.input,
              cacheRead: ev.cacheRead,
              output: ev.output,
              cacheWrite: 0,
              total: ev.total,
            });
            modelCounts.set(ev.model, (modelCounts.get(ev.model) ?? 0) + ev.total);

            const day7 = daily7dMap.get(dateKey);
            if (day7) day7.tokens += ev.total;

            if (ev.ts >= window7dStart) {
              allSessions7d.add(convId);
              addTokenBreakdown(tokens7d, {
                input: ev.input,
                cacheRead: ev.cacheRead,
                output: ev.output,
                cacheWrite: 0,
                total: ev.total,
              });
            }

            if (ev.ts >= window5hStart) {
              addTokenBreakdown(tokens5h, {
                input: ev.input,
                cacheRead: ev.cacheRead,
                output: ev.output,
                cacheWrite: 0,
                total: ev.total,
              });
              if (ev.ts <= ctx.nowMs + 60_000) {
                const idx = Math.min(9, Math.floor((ev.ts - window5hStart) / bucketMs));
                sparkline5h[idx] += ev.total;
              }
            }

            if (lastActivityMs === null || ev.ts > lastActivityMs) {
              lastActivityMs = ev.ts;
            }
          }
        }
      } catch {
        // Ignore unreadable directories
      }
    }
    recordScannedFiles(this.id, scannedTranscripts);

    // Also include conversations/ IDs that may not have a brain folder
    const convDir = path.join(baseDir, 'conversations');
    if (fs.existsSync(convDir)) {
      try {
        for (const entry of fs.readdirSync(convDir, { withFileTypes: true })) {
          const convId = entry.name.replace(/\.[^.]+$/, '');
          if (!convId || allSessionsLifetime.has(convId)) continue;
          allSessionsLifetime.add(convId);
          itemsScanned++;
          try {
            const st = fs.statSync(path.join(convDir, entry.name));
            const dateKey = toLocalDateKey(st.mtimeMs);
            if (!dailySessionSets.has(dateKey)) dailySessionSets.set(dateKey, new Set());
            dailySessionSets.get(dateKey)!.add(convId);
            if (!historyMap.has(dateKey)) {
              historyMap.set(dateKey, { date: dateKey, tokens: 0, sessions: 0, apiValueUsd: 0 });
            }
            if (st.mtimeMs >= window7dStart) allSessions7d.add(convId);
          } catch {
            // Skip
          }
        }
      } catch {
        // Skip
      }
    }

    for (const [dateKey, day] of historyMap.entries()) {
      day.sessions = dailySessionSets.get(dateKey)?.size ?? 0;
    }
    for (const [dateKey, day] of daily7dMap.entries()) {
      day.sessions = dailySessionSets.get(dateKey)?.size ?? 0;
    }

    let topModel: string | null = null;
    let topModelTokens = 0;
    for (const [model, count] of modelCounts.entries()) {
      if (count > topModelTokens) {
        topModel = model;
        topModelTokens = count;
      }
    }

    // 2. Cached official live quota source from `agy usage --json` (updated in background)
    const agyLive = cachedAgyLive;

    const snapshotCandidates = [
      ...(ctx.customPath && ctx.customPath.endsWith('.json') ? [ctx.customPath] : []),
      path.join(baseDir, 'quota_snapshot.json'),
    ];
    let snapshot: AntigravitySnapshotFile | null = null;
    if (!agyLive) {
      for (const candidate of snapshotCandidates) {
        try {
          if (fs.existsSync(candidate)) {
            const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as AntigravitySnapshotFile;
            if (parsed && typeof parsed === 'object') {
              snapshot = parsed;
              break;
            }
          }
        } catch {
          // Ignore invalid JSON
        }
      }
    }

    const exactSubQuotas = agyLive
      ? agyLive.subQuotas
      : snapshot
        ? [
            {
              id: 'gemini',
              label: 'Gemini Models',
              usedPercent:
                typeof snapshot.gemini?.usedPercent === 'number'
                  ? Math.min(100, Math.max(0, snapshot.gemini.usedPercent))
                  : null,
              resetsAt: snapshot.gemini?.resetsAt ?? null,
              weeklyUsedPercent: null,
              weeklyResetsAt: null,
            },
            {
              id: 'claude_gpt',
              label: 'Claude / GPT Models',
              usedPercent:
                typeof snapshot.claudeGpt?.usedPercent === 'number'
                  ? Math.min(100, Math.max(0, snapshot.claudeGpt.usedPercent))
                  : null,
              resetsAt: snapshot.claudeGpt?.resetsAt ?? null,
              weeklyUsedPercent: null,
              weeklyResetsAt: null,
            },
          ]
        : [
            { id: 'gemini', label: 'Gemini Models', usedPercent: null, resetsAt: null, weeklyUsedPercent: null, weeklyResetsAt: null },
            { id: 'claude_gpt', label: 'Claude / GPT Models', usedPercent: null, resetsAt: null, weeklyUsedPercent: null, weeklyResetsAt: null },
          ];

    const exactWeekly = agyLive && agyLive.maxWeeklyUsed !== null
      ? {
          usedPercent: agyLive.maxWeeklyUsed,
          resetsAt: agyLive.maxWeeklyReset,
          estimatedQuotaUsd: null,
          windowMinutes: 10080,
        }
      : typeof snapshot?.weeklyUsedPercent === 'number'
        ? {
            usedPercent: Math.min(100, Math.max(0, snapshot.weeklyUsedPercent)),
            resetsAt: null,
            estimatedQuotaUsd: null,
            windowMinutes: 10080,
          }
        : null;

    const exactCredits =
      typeof snapshot?.creditsUsd === 'number'
        ? { balanceUsd: snapshot.creditsUsd, hasCredits: snapshot.creditsUsd > 0 }
        : null;

    const hasExactQuota = Boolean(agyLive || snapshot);
    const detected = hasExactQuota || dirExists;

    return {
      providerId: this.id,
      detected,
      syncCapability: hasExactQuota ? 'auto' : dirExists ? 'hybrid' : 'manual',
      pathsChecked,
      matchedPath: dirExists ? baseDir : agyLive ? 'agy usage --json' : null,
      filesScanned: itemsScanned,
      sessionCount7d: allSessions7d.size,
      sessionCountLifetime: allSessionsLifetime.size,
      lastActivityAt: lastActivityMs !== null ? new Date(lastActivityMs).toISOString() : null,
      planType: null,
      tokens5h,
      tokens7d,
      tokensLifetime,
      apiValue5hUsd: 0,
      apiValue7dUsd: 0,
      sparkline5h,
      burnRateTokensPerHour: 0,
      estimatedWindowResetsAt: null,
      exactFiveHour: null,
      exactWeekly,
      exactCredits,
      exactSubQuotas,
      daily7d: [...daily7dMap.values()],
      dailyHistory: buildSortedDailyHistory(historyMap),
      topModel,
      note: agyLive
        ? 'Exact 5h & weekly % left auto-synced from the official `agy usage --json` CLI; tokens & sessions from ~/.gemini/antigravity.'
        : snapshot
          ? 'Loaded dual sub-quotas from local Antigravity quota snapshot.'
          : isAgyRefreshing()
            ? 'Fetching live quotas from the official `agy usage --json` CLI in background…'
            : 'Install and sign into the official Antigravity CLI (`agy`) for live automatic quota sync.',
    };
  }
}
