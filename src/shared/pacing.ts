export type PaceColor = 'healthy' | 'warning' | 'danger' | 'neutral';

export interface BarPacingState {
  /** 0..100 percent of the rolling window that has already elapsed */
  elapsedPercent: number | null;
  /** Semantic color comparing used % against elapsed time % */
  paceColor: PaceColor;
  /** True when time is nearly up and current average burn won't finish the quota */
  underpaceWarning: boolean;
  /** Projected % used by the time the window resets at current average pace */
  projectedFinalPercent: number | null;
  /** Estimated minutes until hitting 100% if current pace exceeds remaining window */
  etaMinutesToFull: number | null;
}

/** From this speed on the needle is in the red */
export const FAST_SPEED = 1.5;

/** Limits count as live only while recent */
export const LIVE_FOR_MS = 10 * 60_000;

const WEEK_MS = 7 * 24 * 60 * 60_000;

/** Claude's weekly limit resets at the same time every week, so any known reset gives the next one. */
export function nextWeeklyReset(known: string | null | undefined, nowMs = Date.now()): string | null {
  const ms = Date.parse(known ?? '');
  if (Number.isNaN(ms)) return null;
  return new Date(ms + (Math.floor((nowMs - ms) / WEEK_MS) + 1) * WEEK_MS).toISOString();
}

export function computeBarPacing(opts: {
  usedPercent: number | null;
  resetsAt: string | null;
  windowMinutes: number;
  usingCredits?: boolean;
  /** The measured speed; without one the ETA goes by the average so far */
  speed?: number | null;
  nowMs?: number;
}): BarPacingState {
  const { usedPercent, resetsAt, windowMinutes, usingCredits = false, speed = null, nowMs = Date.now() } = opts;

  let elapsedPercent: number | null = null;
  let remainingMinutes: number | null = null;
  if (resetsAt && windowMinutes > 0) {
    const resetMs = Date.parse(resetsAt);
    if (Number.isFinite(resetMs)) {
      const windowMs = windowMinutes * 60_000;
      const remainingMs = Math.max(0, resetMs - nowMs);
      remainingMinutes = remainingMs / 60_000;
      elapsedPercent = Math.min(100, Math.max(0, ((windowMs - remainingMs) / windowMs) * 100));
    }
  }

  let paceColor: PaceColor = 'neutral';
  if (usingCredits || (usedPercent !== null && usedPercent >= 100)) {
    paceColor = 'danger';
  } else if (usedPercent === null) {
    paceColor = 'neutral';
  } else if (elapsedPercent !== null) {
    const delta = usedPercent - elapsedPercent;
    if (delta > 15) {
      paceColor = 'danger';
    } else if (delta >= -8) {
      paceColor = 'warning';
    } else {
      paceColor = 'healthy';
    }
  } else {
    paceColor = usedPercent >= 85 ? 'warning' : 'healthy';
  }

  let underpaceWarning = false;
  let projectedFinalPercent: number | null = null;
  if (
    usedPercent !== null &&
    elapsedPercent !== null &&
    elapsedPercent >= 60 &&
    usedPercent < 92 &&
    !usingCredits
  ) {
    projectedFinalPercent = Math.round((usedPercent / Math.max(1, elapsedPercent)) * 100);
    if (projectedFinalPercent < 85) {
      underpaceWarning = true;
    }
  }

  let etaMinutesToFull: number | null = null;
  if (
    usedPercent !== null &&
    usedPercent >= 5 &&
    usedPercent < 100 &&
    !usingCredits &&
    elapsedPercent !== null &&
    elapsedPercent >= 3 &&
    remainingMinutes !== null &&
    windowMinutes > 0
  ) {
    const elapsedMinutes = (elapsedPercent / 100) * windowMinutes;
    const ratePctPerMin =
      speed === null ? usedPercent / Math.max(0.5, elapsedMinutes) : (speed * 100) / windowMinutes;
    const eta = (100 - usedPercent) / ratePctPerMin;
    if (Number.isFinite(eta) && eta > 0 && eta < remainingMinutes * 0.95) {
      etaMinutesToFull = Math.round(eta);
    }
  }

  return {
    elapsedPercent,
    paceColor,
    underpaceWarning,
    projectedFinalPercent,
    etaMinutesToFull,
  };
}
