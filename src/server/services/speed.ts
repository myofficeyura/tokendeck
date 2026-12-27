import fs from 'node:fs';
import path from 'node:path';
import { LIVE_FOR_MS } from '../../shared/pacing.js';
import type { ProviderView } from '../../shared/types.js';
import { DATA_DIR, writeFileAtomic } from '../store.js';

/** A used % an agent reported, and when */
type Reading = [ms: number, percent: number];

const READINGS_FILE = path.join(DATA_DIR, 'speed_readings.json');
let allReadings: Record<string, Reading[]> | null = null;

function loadReadings(): Record<string, Reading[]> {
  if (allReadings) return allReadings;
  try {
    const parsed = JSON.parse(fs.readFileSync(READINGS_FILE, 'utf8'));
    return (allReadings = Object.fromEntries(Object.entries(parsed).filter(([, r]) => Array.isArray(r))) as Record<string, Reading[]>);
  } catch {
    return (allReadings = {}); // Missing or corrupted: speeds start over
  }
}

/** Adds a reading to those of the same window. An unchanged stretch keeps only its first and last one. */
export function addReading(readings: Reading[], [ms, percent]: Reading, windowStartMs: number): Reading[] {
  // Usage only grows within a window, so a higher earlier reading belongs to one that is over
  const kept = readings.filter(([t, p]) => t >= windowStartMs && t < ms && p <= percent);
  if (kept.at(-1)?.[1] === percent && kept.at(-2)?.[1] === percent) kept.pop();
  return [...kept, [ms, percent]];
}

/**
 * How fast the limit was being used up to the last reading: 1 is the speed that uses exactly 100% in one
 * window. A 5-hour limit is measured over 10 minutes, a weekly one over a day so that nights even out.
 * Usage between two readings counts as steady, so after a gap this is the average since the last one.
 */
export function measureSpeed(readings: Reading[], windowStartMs: number, windowMinutes: number): number {
  const lookbackMinutes = windowMinutes > 1440 ? 1440 : windowMinutes / 30;
  const [lastMs, used] = readings[readings.length - 1];
  const sinceMs = lastMs - lookbackMinutes * 60_000;
  const points: Reading[] = [[windowStartMs, 0], ...readings];
  const next = points.findIndex(([t]) => t > sinceMs);
  let usedThen = 0;
  if (next > 0) {
    const [[t0, p0], [t1, p1]] = [points[next - 1], points[next]];
    usedThen = p0 + ((p1 - p0) * (sinceMs - t0)) / (t1 - t0);
  }
  return ((used - usedThen) / 100) * (windowMinutes / lookbackMinutes);
}

function withSpeeds(view: ProviderView, saved: Record<string, Reading[]>, nowMs: number): ProviderView {
  const readAtMs = Date.parse(view.limitsUpdatedAt ?? '');
  // Codex logs every turn here, so its last reading still holds now
  const holdsNow = view.id === 'openai';

  const track = (key: string, usedPercent: number | null, resetsAt: string | null, windowMinutes: number) => {
    if (usedPercent === null) return null;
    if (!resetsAt) return usedPercent === 0 ? 0 : null;
    const id = `${view.id}.${key}`;
    const windowStartMs = Date.parse(resetsAt) - windowMinutes * 60_000;
    let readings = addReading(saved[id] ?? [], [readAtMs, usedPercent], windowStartMs);
    if (holdsNow) readings = addReading(readings, [nowMs, usedPercent], windowStartMs);
    saved[id] = readings;
    return holdsNow || nowMs - readAtMs <= LIVE_FOR_MS ? measureSpeed(readings, windowStartMs, windowMinutes) : null;
  };

  const { fiveHour, weekly, subQuotas } = view;
  return {
    ...view,
    fiveHour: { ...fiveHour, speed: track('5h', fiveHour.usedPercent, fiveHour.resetsAt, fiveHour.windowMinutes) },
    weekly: { ...weekly, speed: track('weekly', weekly.usedPercent, weekly.resetsAt, weekly.windowMinutes) },
    subQuotas:
      subQuotas?.map((sub) => ({
        ...sub,
        speed: track(`${sub.id}.5h`, sub.usedPercent, sub.resetsAt, fiveHour.windowMinutes),
        weeklySpeed: track(`${sub.id}.weekly`, sub.weeklyUsedPercent, sub.weeklyResetsAt, weekly.windowMinutes),
      })) ?? null,
  };
}

/** Records the limits in these views and fills in how fast each one is being used. */
export function addSpeeds(views: ProviderView[], nowMs: number): ProviderView[] {
  const saved = loadReadings();
  const result = views.map((view) => withSpeeds(view, saved, nowMs));
  void writeFileAtomic(READINGS_FILE, JSON.stringify(saved)).catch(() => {});
  return result;
}
