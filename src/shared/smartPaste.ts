import type { ProviderId, ProviderManualState } from './types.js';

export interface SmartPasteResult {
  patch: ProviderManualState;
  summary: string[];
}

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

function parseResetIso(text: string, nowMs: number): { iso: string; label: string } | null {
  // 1. Relative duration: "resets in 2h 14m", "in 45 min", "1 hr 30 m", "2 hours"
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
      };
    }
  }

  // 2. Clock time: "resets at 4:30 PM", "resets 16:30", "at 9pm"
  const clockMatch = text.match(
    /(?:resets?\s*(?:at)?|at)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i,
  );
  if (clockMatch) {
    let hour = Number(clockMatch[1]);
    const minute = Number(clockMatch[2] || 0);
    const mer = clockMatch[3]?.toLowerCase();
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      if (mer === 'pm' && hour < 12) hour += 12;
      if (mer === 'am' && hour === 12) hour = 0;

      const candidate = new Date(nowMs);
      candidate.setHours(hour, minute, 0, 0);
      if (candidate.getTime() <= nowMs) {
        candidate.setDate(candidate.getDate() + 1);
      }
      const hh = String(candidate.getHours()).padStart(2, '0');
      const mm = String(candidate.getMinutes()).padStart(2, '0');
      return {
        iso: candidate.toISOString(),
        label: `Resets at ${hh}:${mm}`,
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
    // Parse weekly % first so it doesn't collide with the 5h window
    let weeklyUsed: number | null = null;
    for (const line of lines) {
      const lower = line.toLowerCase();
      if (/\b(week|weekly|7-?day|7d)\b/.test(lower)) {
        const pct = parsePercentFromSegment(line);
        if (pct !== null) {
          weeklyUsed = pct;
          break;
        }
      }
    }
    if (weeklyUsed === null) {
      const inlineWeekly = text.match(
        /(?:week|weekly|7-?day|7d)[^%\n]{0,24}?(\d{1,3}(?:\.\d+)?)\s*%/i,
      );
      if (inlineWeekly) {
        weeklyUsed = clampPct(Number.parseFloat(inlineWeekly[1]));
      }
    }
    if (weeklyUsed !== null) {
      patch.weeklyUsedPercent = weeklyUsed;
      summary.push(`Weekly: ${weeklyUsed}%`);
    }

    // Parse 5h / current session %
    let fiveHourUsed: number | null = null;
    for (const line of lines) {
      const lower = line.toLowerCase();
      if (/\b(week|weekly|7-?day|7d)\b/.test(lower) && !/\b(5h|5-?hour|session|current)\b/.test(lower)) {
        continue;
      }
      if (/\b(5h|5-?hour|session|current|window|limit|used|left|remaining)\b/.test(lower)) {
        const pct = parsePercentFromSegment(line);
        if (pct !== null) {
          fiveHourUsed = pct;
          break;
        }
      }
    }
    if (fiveHourUsed === null) {
      // Fallback: pick first % in text that isn't explicitly on a weekly line
      for (const line of lines) {
        if (/\b(week|weekly|7-?day|7d)\b/.test(line.toLowerCase())) continue;
        const pct = parsePercentFromSegment(line);
        if (pct !== null) {
          fiveHourUsed = pct;
          break;
        }
      }
    }
    if (fiveHourUsed !== null) {
      patch.fiveHourUsedPercent = fiveHourUsed;
      summary.push(`5h: ${fiveHourUsed}% used`);
    }
  }

  // Global reset timer (if not already captured or for single-pool cards)
  const reset = parseResetIso(text, nowMs);
  if (reset) {
    patch.fiveHourResetsAt = reset.iso;
    summary.push(reset.label);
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
