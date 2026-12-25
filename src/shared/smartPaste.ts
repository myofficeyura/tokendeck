import type { ProviderId, ProviderManualState } from './types.js';

export interface SmartPasteResult {
  patch: ProviderManualState;
  summary: string[];
}

const MONTH_MAP: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

const WEEKDAY_MAP: Record<string, number> = {
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
};

function clampPct(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.min(100, Math.max(0, Math.round(val)));
}

function parsePercentFromSegment(segment: string): number | null {
  const match = segment.match(/(\d{1,3}(?:\.\d+)?)\s*%/);
  if (!match) return null;
  const raw = Number.parseFloat(match[1]);
  if (!Number.isFinite(raw) || raw < 0 || raw > 100) return null;

  const after = segment.slice((match.index ?? 0) + match[0].length, (match.index ?? 0) + match[0].length + 18).toLowerCase();
  const before = segment.slice(Math.max(0, (match.index ?? 0) - 18), match.index ?? 0).toLowerCase();
  const isRemaining =
    /\b(left|remaining|avail|available|free)\b/.test(after) ||
    /\b(remaining|left)\b/.test(before);

  return clampPct(isRemaining ? 100 - raw : raw);
}

function parseTimeOfDay(hourRaw: string, minRaw: string | undefined, merRaw: string | undefined): { hour: number; minute: number } | null {
  let hour = Number(hourRaw);
  const minute = Number(minRaw || 0);
  const mer = merRaw?.toLowerCase();
  if (!Number.isFinite(hour) || hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  if (mer === 'pm' && hour < 12) hour += 12;
  if (mer === 'am' && hour === 12) hour = 0;
  return { hour, minute };
}

function parseResetIso(
  text: string,
  nowMs: number,
): { iso: string; label: string; durationMs: number } | null {
  // 1. Relative duration: "resets in 3d 12h", "resets in 2h 14m", "in 45 min"
  const relMatch = text.match(
    /\b(?:resets?\s+in|in)\s+(?:(\d+)\s*(?:d|day|days)\s*)?(?:(\d+)\s*(?:h|hr|hrs|hour|hours)\s*)?(?:(\d+)\s*(?:m|min|mins|minute|minutes)\b)?/i,
  );
  if (relMatch && (relMatch[1] || relMatch[2] || relMatch[3])) {
    const days = Number(relMatch[1] || 0);
    const hours = Number(relMatch[2] || 0);
    const mins = Number(relMatch[3] || 0);
    const totalMs = (days * 86400 + hours * 3600 + mins * 60) * 1000;
    if (totalMs > 0 && totalMs <= 30 * 86400 * 1000) {
      const parts: string[] = [];
      if (days) parts.push(`${days}d`);
      if (hours) parts.push(`${hours}h`);
      if (mins) parts.push(`${mins}m`);
      return {
        iso: new Date(nowMs + totalMs).toISOString(),
        label: `Resets in ${parts.join(' ')}`,
        durationMs: totalMs,
      };
    }
  }

  // 2. Month + day + optional time: "Resets Dec 30, 4:00 PM", "Resets Jan 2 at 11pm", "Resets Dec 30"
  const monthMatch = text.match(
    /\b(?:resets?\s*(?:on|at)?\s*)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:[,\s]+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?\b/i,
  );
  if (monthMatch) {
    const month = MONTH_MAP[monthMatch[1].toLowerCase()];
    const day = Number(monthMatch[2]);
    if (month !== undefined && day >= 1 && day <= 31) {
      const tod = monthMatch[3] ? parseTimeOfDay(monthMatch[3], monthMatch[4], monthMatch[5]) : { hour: 0, minute: 0 };
      if (tod) {
        const now = new Date(nowMs);
        const candidate = new Date(now.getFullYear(), month, day, tod.hour, tod.minute, 0, 0);
        if (candidate.getTime() <= nowMs) {
          candidate.setFullYear(candidate.getFullYear() + 1);
        }
        const short = candidate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        const hh = String(candidate.getHours()).padStart(2, '0');
        const mm = String(candidate.getMinutes()).padStart(2, '0');
        return {
          iso: candidate.toISOString(),
          label: `Resets ${short} ${hh}:${mm}`,
          durationMs: candidate.getTime() - nowMs,
        };
      }
    }
  }

  // 3. Weekday + optional time: "Resets Tue 11:00 PM", "Resets Thu at 4pm", "Resets Monday 16:00"
  const weekdayMatch = text.match(
    /\b(?:resets?\s*(?:on|at)?\s*)?(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)(?:[,\s]+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?\b/i,
  );
  if (weekdayMatch) {
    const targetDay = WEEKDAY_MAP[weekdayMatch[1].toLowerCase()];
    if (targetDay !== undefined) {
      const tod = weekdayMatch[2]
        ? parseTimeOfDay(weekdayMatch[2], weekdayMatch[3], weekdayMatch[4])
        : { hour: 0, minute: 0 };
      if (tod) {
        const candidate = new Date(nowMs);
        candidate.setHours(tod.hour, tod.minute, 0, 0);
        let diffDays = (targetDay - candidate.getDay() + 7) % 7;
        if (diffDays === 0 && candidate.getTime() <= nowMs) {
          diffDays = 7;
        }
        candidate.setDate(candidate.getDate() + diffDays);
        const dayName = candidate.toLocaleDateString('en-US', { weekday: 'short' });
        const hh = String(candidate.getHours()).padStart(2, '0');
        const mm = String(candidate.getMinutes()).padStart(2, '0');
        return {
          iso: candidate.toISOString(),
          label: `Resets ${dayName} ${hh}:${mm}`,
          durationMs: candidate.getTime() - nowMs,
        };
      }
    }
  }

  // 4. Clock time: "resets at 4:30 PM", "resets 16:30", "at 9pm"
  const clockMatch = text.match(
    /(?:resets?\s*(?:at)?|at)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i,
  );
  if (clockMatch) {
    const tod = parseTimeOfDay(clockMatch[1], clockMatch[2], clockMatch[3]);
    if (tod) {
      const candidate = new Date(nowMs);
      candidate.setHours(tod.hour, tod.minute, 0, 0);
      if (candidate.getTime() <= nowMs) {
        candidate.setDate(candidate.getDate() + 1);
      }
      const hh = String(candidate.getHours()).padStart(2, '0');
      const mm = String(candidate.getMinutes()).padStart(2, '0');
      return {
        iso: candidate.toISOString(),
        label: `Resets at ${hh}:${mm}`,
        durationMs: candidate.getTime() - nowMs,
      };
    }
  }

  return null;
}

function parseCreditsUsd(text: string): number | null {
  const labeled = text.match(
    /(?:credits?|extra\s*usage|balance|overflow)[^\d$]{0,20}\$\s*(\d+(?:\.\d{1,2})?)/i,
  );
  if (labeled) {
    const n = Number.parseFloat(labeled[1]);
    if (Number.isFinite(n) && n >= 0) return Number(n.toFixed(2));
  }

  const anyDollar = text.match(/\$\s*(\d+(?:\.\d{1,2})?)/);
  if (anyDollar) {
    const n = Number.parseFloat(anyDollar[1]);
    if (Number.isFinite(n) && n >= 0) return Number(n.toFixed(2));
  }

  return null;
}

export function parseSmartPaste(
  rawText: string,
  providerId: ProviderId,
  nowMs = Date.now(),
): SmartPasteResult {
  const text = rawText.trim();
  const patch: ProviderManualState = {};
  const summary: string[] = [];
  if (!text) return { patch, summary };

  const lines = text
    .split(/\r?\n|[·•|;]+/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Special handling for Antigravity dual sub-quotas
  if (providerId === 'antigravity') {
    const subQuotas: NonNullable<ProviderManualState['subQuotas']> = {};

    for (const line of lines) {
      const lower = line.toLowerCase();
      const pct = parsePercentFromSegment(line);
      if (pct === null) continue;
      const reset = parseResetIso(line, nowMs);

      if (lower.includes('gemini')) {
        subQuotas.gemini = { usedPercent: pct, ...(reset ? { resetsAt: reset.iso } : {}) };
        summary.push(`Gemini: ${pct}% used`);
      } else if (lower.includes('claude') || lower.includes('gpt')) {
        subQuotas.claude_gpt = { usedPercent: pct, ...(reset ? { resetsAt: reset.iso } : {}) };
        summary.push(`Claude/GPT: ${pct}% used`);
      }
    }

    if (Object.keys(subQuotas).length > 0) {
      patch.subQuotas = subQuotas;
    } else {
      const firstPct = parsePercentFromSegment(text);
      if (firstPct !== null) {
        const reset = parseResetIso(text, nowMs);
        patch.subQuotas = {
          gemini: { usedPercent: firstPct, ...(reset ? { resetsAt: reset.iso } : {}) },
        };
        summary.push(`Gemini: ${firstPct}% used`);
      }
    }
  } else {
    // Section-aware parsing so 5h and Weekly limits AND their reset timers never collide
    let currentSection: 'five_hour' | 'weekly' | null = null;
    let fiveHourResetLabel: string | null = null;
    let weeklyResetLabel: string | null = null;

    for (const line of lines) {
      const lower = line.toLowerCase();
      const mentionsWeekly = /\b(week|weekly|7-?day|7d|all\s+models)\b/.test(lower);
      const mentionsFiveHour = /\b(5h|5-?hour|current\s+session|session)\b/.test(lower);

      if (mentionsWeekly && !mentionsFiveHour) {
        currentSection = 'weekly';
      } else if (mentionsFiveHour && !mentionsWeekly) {
        currentSection = 'five_hour';
      }

      const pct = parsePercentFromSegment(line);
      if (pct !== null) {
        if (currentSection === 'weekly' && typeof patch.weeklyUsedPercent !== 'number') {
          patch.weeklyUsedPercent = pct;
          summary.push(`Weekly: ${pct}%`);
        } else if (currentSection !== 'weekly' && typeof patch.fiveHourUsedPercent !== 'number') {
          patch.fiveHourUsedPercent = pct;
          summary.push(`5h: ${pct}% used`);
        }
      }

      const reset = parseResetIso(line, nowMs);
      if (reset) {
        const target =
          currentSection === 'weekly' || (currentSection === null && reset.durationMs > 24 * 3600_000)
            ? 'weekly'
            : 'five_hour';
        if (target === 'weekly' && !patch.weeklyResetsAt) {
          patch.weeklyResetsAt = reset.iso;
          weeklyResetLabel = `Weekly: ${reset.label}`;
        } else if (target === 'five_hour' && !patch.fiveHourResetsAt) {
          patch.fiveHourResetsAt = reset.iso;
          fiveHourResetLabel = reset.label;
        }
      }
    }

    // Fallback for inline "weekly 42%" without line breaks
    if (typeof patch.weeklyUsedPercent !== 'number') {
      const inlineWeekly = text.match(
        /(?:week|weekly|7-?day|7d)[^%\n]{0,24}?(\d{1,3}(?:\.\d+)?)\s*%/i,
      );
      if (inlineWeekly) {
        patch.weeklyUsedPercent = clampPct(Number.parseFloat(inlineWeekly[1]));
        summary.push(`Weekly: ${patch.weeklyUsedPercent}%`);
      }
    }

    if (!patch.fiveHourResetsAt && !patch.weeklyResetsAt) {
      const fallbackReset = parseResetIso(text, nowMs);
      if (fallbackReset) {
        if (fallbackReset.durationMs > 24 * 3600_000) {
          patch.weeklyResetsAt = fallbackReset.iso;
          weeklyResetLabel = `Weekly: ${fallbackReset.label}`;
        } else {
          patch.fiveHourResetsAt = fallbackReset.iso;
          fiveHourResetLabel = fallbackReset.label;
        }
      }
    }

    if (fiveHourResetLabel) summary.push(fiveHourResetLabel);
    if (weeklyResetLabel) summary.push(weeklyResetLabel);
  }

  // Credits / dollar balance
  const credits = parseCreditsUsd(text);
  if (credits !== null) {
    patch.creditsBalanceUsd = credits;
    summary.push(`Credits: $${credits.toFixed(2)}`);
  }

  // Credit overflow phrase detection
  const lowerAll = text.toLowerCase();
  if (
    /using\s+credits|extra\s+usage\s+(?:is\s+)?active|overflow\s+active/.test(lowerAll) ||
    (patch.fiveHourUsedPercent === 100 && credits !== null && credits > 0)
  ) {
    patch.usingCreditsOverride = true;
    summary.push('Using Credits');
  }

  return { patch, summary };
}
