import fs from 'node:fs';
import path from 'node:path';
import type { DailyActivity, ProviderId, TokenBreakdown } from '../../shared/types.js';
import { addTokenBreakdown, emptyTokenBreakdown } from '../../shared/pricing.js';
import { DATA_DIR, writeFileAtomic } from '../store.js';
import { computeSparklineAndBurn, FIVE_HOURS_MS, toLocalDateKey, type LogFile } from './utils.js';

const SIX_HOURS_MS = 6 * 3_600_000;
const MAX_CHUNK_BYTES = 16 * 1024 * 1024;
const INDEX_FILE = path.join(DATA_DIR, 'file_index.json');
const INDEX_VERSION = 2;

export interface UsageEvent extends TokenBreakdown {
  ts: number;
  sessionId: string;
}

export interface CodexRateLimits {
  primary?: { used_percent?: number; window_minutes?: number; resets_at?: number | null } | null;
  secondary?: { used_percent?: number; window_minutes?: number; resets_at?: number | null } | null;
  credits?: { has_credits?: boolean; balance?: string | number | null } | null;
  plan_type?: string | null;
}

export interface LogParser {
  /** Only lines containing one of these are JSON-parsed */
  markers: string[];
  onRecord(record: object): void;
  /** Keyed by message id where there is one, so a later copy of a message replaces the earlier one */
  events: Map<string, UsageEvent>;
  /** Set when a session counts on its start day even without token events */
  startedAt?: number;
  rateLimits?: { ts: number; data: CodexRateLimits };
}

interface FileUsage {
  mtimeMs: number;
  size: number;
  tokens: TokenBreakdown;
  daily: Record<string, number>;
  sessions: Record<string, string[]>;
  rateLimits?: LogParser['rateLimits'];
}

type UsageIndex = Partial<Record<ProviderId, Record<string, FileUsage>>>;

let index: UsageIndex | null = null;
let indexDirty = false;
let flushTimer: NodeJS.Timeout | null = null;

/** Parser state of logs still being written, so a rescan only reads the appended bytes. */
const openLogs = new WeakMap<FileUsage, { offset: number; parser: LogParser }>();

function loadIndex(): UsageIndex {
  if (index) return index;
  try {
    const parsed = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8')) as { version?: number; providers?: UsageIndex };
    if (parsed.version === INDEX_VERSION && parsed.providers) return (index = parsed.providers);
  } catch {
    // Missing or corrupted cache: rebuild it
  }
  return (index = {});
}

function scheduleIndexFlush(): void {
  indexDirty = true;
  flushTimer ??= setTimeout(async () => {
    indexDirty = false;
    await writeFileAtomic(INDEX_FILE, JSON.stringify({ version: INDEX_VERSION, providers: index })).catch(() => {});
    flushTimer = null;
    if (indexDirty) scheduleIndexFlush();
  }, 1500).unref();
}

function parseLine(line: string, parser: LogParser): boolean {
  if (!parser.markers.some((marker) => line.includes(marker))) return false;
  try {
    parser.onRecord(JSON.parse(line));
    return true;
  } catch {
    return false;
  }
}

/** Feeds the lines after `offset` to the parser and returns the offset to continue from. */
function readNewLines(file: LogFile, offset: number, parser: LogParser): number {
  const fd = fs.openSync(file.path, 'r');
  try {
    const chunk = Buffer.allocUnsafe(Math.min(MAX_CHUNK_BYTES, file.size - offset + 1));
    for (;;) {
      const bytes = fs.readSync(fd, chunk, 0, chunk.length, offset);
      if (bytes === 0) return offset;
      const end = chunk.lastIndexOf(10, bytes - 1) + 1;
      if (end > 0) {
        for (const line of chunk.toString('utf8', 0, end).split('\n')) parseLine(line, parser);
        offset += end;
      } else if (bytes === MAX_CHUNK_BYTES || parseLine(chunk.toString('utf8', 0, bytes), parser)) {
        offset += bytes; // One line over 16 MB is skipped; a complete last line may lack its newline
      } else {
        return offset; // The last line is still being written
      }
    }
  } finally {
    fs.closeSync(fd);
  }
}

function summarize(file: LogFile, parser: LogParser): FileUsage {
  const usage: FileUsage = {
    mtimeMs: file.mtimeMs,
    size: file.size,
    tokens: emptyTokenBreakdown(),
    daily: {},
    sessions: {},
    rateLimits: parser.rateLimits,
  };
  const addSession = (date: string, sessionId: string) => {
    const ids = (usage.sessions[date] ??= []);
    if (!ids.includes(sessionId)) ids.push(sessionId);
  };

  if (parser.startedAt !== undefined) addSession(toLocalDateKey(parser.startedAt), file.sessionId);
  for (const ev of parser.events.values()) {
    const date = toLocalDateKey(ev.ts);
    addTokenBreakdown(usage.tokens, ev);
    usage.daily[date] = (usage.daily[date] ?? 0) + ev.total;
    addSession(date, ev.sessionId);
  }
  return usage;
}

export function scanUsage(
  provider: ProviderId,
  files: LogFile[],
  nowMs: number,
  createParser: (file: LogFile) => LogParser,
  extraSessions: Array<{ ts: number; sessionId: string }> = [],
) {
  const previous = loadIndex()[provider] ?? {};
  const current: Record<string, FileUsage> = {};
  const tokensLifetime = emptyTokenBreakdown();
  const days = new Map<string, { tokens: number; sessions: Set<string> }>();
  const allSessions = new Set<string>();
  const events5h: UsageEvent[] = [];
  let rateLimits: LogParser['rateLimits'];
  let changed = false;

  const day = (date: string) => {
    let entry = days.get(date);
    if (!entry) days.set(date, (entry = { tokens: 0, sessions: new Set() }));
    return entry;
  };
  const addSession = (date: string, sessionId: string) => {
    day(date).sessions.add(sessionId);
    allSessions.add(sessionId);
  };

  for (const file of files) {
    const isRecent = file.mtimeMs >= nowMs - SIX_HOURS_MS;
    let usage: FileUsage | undefined = previous[file.path];
    let log = usage && openLogs.get(usage);

    if (!usage || usage.mtimeMs !== file.mtimeMs || usage.size !== file.size || (isRecent && !log)) {
      try {
        // shortcut: assumes logs are append-only, re-reads from the top only when one shrinks
        if (!log || file.size < log.offset) log = { offset: 0, parser: createParser(file) };
        log.offset = readNewLines(file, log.offset, log.parser);
        usage = summarize(file, log.parser);
        if (isRecent) openLogs.set(usage, log);
        else changed = true;
      } catch {
        // Locked or deleted mid-scan: keep the last known totals and start over next time
        if (!usage) continue;
        openLogs.delete(usage);
      }
    } else if (!isRecent && openLogs.delete(usage)) {
      changed = true;
    }

    current[file.path] = usage;
    addTokenBreakdown(tokensLifetime, usage.tokens);
    for (const date in usage.daily) day(date).tokens += usage.daily[date];
    for (const date in usage.sessions) for (const id of usage.sessions[date]) addSession(date, id);
    if (usage.rateLimits && usage.rateLimits.ts >= (rateLimits?.ts ?? 0)) rateLimits = usage.rateLimits;
    if (isRecent && log) {
      for (const ev of log.parser.events.values()) if (ev.ts >= nowMs - FIVE_HOURS_MS) events5h.push(ev);
    }
  }

  for (const { ts, sessionId } of extraSessions) addSession(toLocalDateKey(ts), sessionId);

  loadIndex()[provider] = current;
  if (changed || Object.keys(previous).length !== Object.keys(current).length) scheduleIndexFlush();

  const { sparkline5h, burnRateTokensPerHour, oldestIn5hMs } = computeSparklineAndBurn(events5h, nowMs);
  const dailyHistory: DailyActivity[] = [...days]
    .map(([date, d]) => ({ date, tokens: d.tokens, sessions: d.sessions.size }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    rateLimits,
    usage: {
      filesScanned: files.length,
      sessionCountLifetime: allSessions.size,
      tokensLifetime,
      dailyHistory,
      sparkline5h,
      burnRateTokensPerHour,
      estimatedWindowResetsAt:
        oldestIn5hMs === null ? null : new Date(oldestIn5hMs + FIVE_HOURS_MS).toISOString(),
    },
  };
}
