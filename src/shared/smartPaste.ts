import type { ProviderId, ProviderManualState } from './types.js';

export interface SmartPasteResult {
  patch: ProviderManualState;
  summary: string[];
}

interface Reading {
  usedPercent?: number;
  resetsAt?: string;
  weeklyUsedPercent?: number;
  weeklyResetsAt?: string;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const FIVE_HOUR = /\b(?:5|five)[\s-]*h(?:(?:ou)?rs?)?\b|\bsession\b/i;
const WEEKLY = /\bweek(?:ly)?\b|\b(?:7|seven)[\s-]*d(?:ays?)?\b|\ball\s+models\b/i;
const LABEL_START = new RegExp(`(?=${FIVE_HOUR.source}|${WEEKLY.source}|\\b(?:gemini|claude|gpt)\\b)`, 'i');

/** Rewrites every reset time into a form that parseReset and the section labels can't misread. */
function normalize(text: string): string {
  return (
    text
      // "in 5h" is a duration, not the 5h section: turn "in 2 hr 14 min" into "in 134min"
      .replace(
        /\bin\s+(?:(\d+)\s*d(?:ays?)?(?![a-z])[\s,]*(?:and\s+)?)?(?:(\d+)\s*h(?:(?:ou)?rs?)?(?![a-z])[\s,]*(?:and\s+)?)?(?:(\d+)\s*m(?:in(?:ute)?s?)?(?![a-z]))?/gi,
        (match, d = 0, h = 0, m = 0) => {
          const minutes = Number(d) * 1440 + Number(h) * 60 + Number(m);
          return minutes > 0 ? `in ${minutes}min ` : match;
        },
      )
      // Codex prints "09:12 on 30 Dec"
      .replace(/(\d{1,2}:\d{2})\s+on\s+(\d{1,2})\s+([a-z]{3,9})/gi, '$3 $2 at $1')
      // The year always follows from the next matching date, and "2027" must not be read as an hour
      .replace(/\b(\d{1,2}),?\s+20\d{2}\b/g, '$1')
  );
}

/** One label with its numbers per segment, also when several share a line ("5h 13% weekly 59% left"). */
function splitSegments(text: string): string[] {
  return text.split(/\r?\n|[·•|;]+/).flatMap((line) => {
    const labelAt = line.search(LABEL_START);
    return labelAt >= 0 && labelAt < line.indexOf('%') ? line.split(LABEL_START) : [line];
  });
}

function parsePercent(segment: string): number | null {
  const match = segment.match(/(\d{1,3}(?:\.\d+)?)\s*%/);
  if (!match) return null;
  const raw = Number.parseFloat(match[1]);
  if (raw > 100) return null;

  const start = match.index ?? 0;
  const end = start + match[0].length;
  const before = segment.slice(Math.max(0, start - 18), start);
  const after = segment.slice(end, end + 18).split('%')[0];
  const isRemaining = /\b(left|remaining|avail|available|free)\b/i.test(after) || /\b(remaining|left)\b/i.test(before);
  return Math.round(isRemaining ? 100 - raw : raw);
}

function parseTimeOfDay(hourRaw: string, minRaw: string | undefined, merRaw: string | undefined): { hour: number; minute: number } | null {
  let hour = Number(hourRaw);
  const minute = Number(minRaw || 0);
  const mer = merRaw?.toLowerCase();
  if (hour > 23 || minute > 59) return null;
  if (mer === 'pm' && hour < 12) hour += 12;
  if (mer === 'am' && hour === 12) hour = 0;
  return { hour, minute };
}

function formatClock(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function parseReset(text: string, nowMs: number): { at: Date; label: string } | null {
  // 1. Relative duration, already normalized to minutes
  const minutes = Number(text.match(/\bin (\d+)min\b/)?.[1] ?? 0);
  if (minutes > 0 && minutes <= 30 * 1440) {
    const parts = [
      [Math.floor(minutes / 1440), 'd'],
      [Math.floor((minutes % 1440) / 60), 'h'],
      [minutes % 60, 'm'],
    ];
    const label = parts.filter(([n]) => n).map(([n, unit]) => `${n}${unit}`).join(' ');
    return { at: new Date(nowMs + minutes * 60_000), label: `Resets in ${label}` };
  }

  // 2. Month + day + optional time: "Resets Dec 30, 4:00 PM", "Resets Jan 2 at 11pm", "Resets Dec 30"
  const monthMatch = text.match(
    /\b(?:resets?\s*(?:on|at)?\s*)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:[,\s]+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?\b/i,
  );
  if (monthMatch) {
    const month = MONTHS.indexOf(monthMatch[1].slice(0, 3).toLowerCase());
    const day = Number(monthMatch[2]);
    const tod = parseTimeOfDay(monthMatch[3] ?? '0', monthMatch[4], monthMatch[5]);
    if (tod && day >= 1 && day <= 31) {
      const at = new Date(new Date(nowMs).getFullYear(), month, day, tod.hour, tod.minute);
      if (at.getTime() <= nowMs) at.setFullYear(at.getFullYear() + 1);
      const date = at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      return { at, label: `Resets ${date} ${formatClock(at)}` };
    }
  }

  // 3. Weekday + optional time: "Resets Tue 11:00 PM", "Resets Thu at 4pm", "Resets Monday 16:00"
  const weekdayMatch = text.match(
    /\b(?:resets?\s*(?:on|at)?\s*)?(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)(?:[,\s]+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?\b/i,
  );
  if (weekdayMatch) {
    const tod = parseTimeOfDay(weekdayMatch[2] ?? '0', weekdayMatch[3], weekdayMatch[4]);
    if (tod) {
      const at = new Date(nowMs);
      at.setHours(tod.hour, tod.minute, 0, 0);
      const diffDays = (WEEKDAYS.indexOf(weekdayMatch[1].slice(0, 3).toLowerCase()) - at.getDay() + 7) % 7;
      at.setDate(at.getDate() + (diffDays === 0 && at.getTime() <= nowMs ? 7 : diffDays));
      return { at, label: `Resets ${at.toLocaleDateString('en-US', { weekday: 'short' })} ${formatClock(at)}` };
    }
  }

  // 4. Clock time: "resets at 4:30 PM", "resets 16:30", "at 9pm"
  const clockMatch = text.match(
    /(?:resets?\s*(?:at)?|at)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i,
  );
  if (clockMatch) {
    const tod = parseTimeOfDay(clockMatch[1], clockMatch[2], clockMatch[3]);
    if (tod) {
      const at = new Date(nowMs);
      at.setHours(tod.hour, tod.minute, 0, 0);
      if (at.getTime() <= nowMs) at.setDate(at.getDate() + 1);
      return { at, label: `Resets at ${formatClock(at)}` };
    }
  }

  return null;
}

function parseCreditsUsd(text: string): number | null {
  const match =
    text.match(/(?:credits?|extra\s*usage|balance|overflow)[^\d$]{0,20}\$\s*(\d[\d,]*(?:\.\d{1,2})?)/i) ??
    text.match(/\$\s*(\d[\d,]*(?:\.\d{1,2})?)/);
  return match ? Number.parseFloat(match[1].replace(/,/g, '')) : null;
}

export function parseSmartPaste(
  rawText: string,
  providerId: ProviderId,
  nowMs = Date.now(),
): SmartPasteResult {
  const text = normalize(rawText);
  const isAntigravity = providerId === 'antigravity';
  const patch: ProviderManualState = {};
  const summary: string[] = [];
  const readings: Record<string, Reading> = {};

  let pool = 'gemini';
  let section: 'five_hour' | 'weekly' | null = null;
  for (const segment of splitSegments(text)) {
    const mentionedPool = /\bgemini\b/i.test(segment) ? 'gemini' : /\b(claude|gpt)\b/i.test(segment) ? 'claude_gpt' : null;
    if (isAntigravity && mentionedPool) {
      pool = mentionedPool;
      section = null;
    }
    const isWeekly = WEEKLY.test(segment);
    if (isWeekly !== FIVE_HOUR.test(segment)) section = isWeekly ? 'weekly' : 'five_hour';

    const poolLabel = !isAntigravity ? '' : pool === 'gemini' ? 'Gemini ' : 'Claude/GPT ';
    const reading = (readings[pool] ??= {});
    const pct = parsePercent(segment);
    if (pct !== null) {
      const key = section === 'weekly' ? 'weeklyUsedPercent' : 'usedPercent';
      if (reading[key] === undefined) {
        reading[key] = pct;
        summary.push(`${poolLabel}${section === 'weekly' ? 'Weekly' : '5h'}: ${pct}% used`);
      }
    }

    const reset = parseReset(segment, nowMs);
    if (reset) {
      const weeklyReset = section === 'weekly' || (section === null && reset.at.getTime() - nowMs > 24 * 3_600_000);
      const key = weeklyReset ? 'weeklyResetsAt' : 'resetsAt';
      if (reading[key] === undefined) {
        reading[key] = reset.at.toISOString();
        summary.push(`${poolLabel}${weeklyReset ? 'Weekly' : '5h'}: ${reset.label}`);
      }
    }
  }

  const found = Object.entries(readings).filter(([, reading]) => Object.keys(reading).length > 0);
  if (isAntigravity) {
    if (found.length > 0) patch.subQuotas = Object.fromEntries(found);
  } else if (found.length > 0) {
    const { usedPercent, resetsAt, weeklyUsedPercent, weeklyResetsAt } = found[0][1];
    if (usedPercent !== undefined) patch.fiveHourUsedPercent = usedPercent;
    if (resetsAt) patch.fiveHourResetsAt = resetsAt;
    if (weeklyUsedPercent !== undefined) patch.weeklyUsedPercent = weeklyUsedPercent;
    if (weeklyResetsAt) patch.weeklyResetsAt = weeklyResetsAt;
  }

  const credits = parseCreditsUsd(text);
  if (credits !== null) {
    patch.creditsBalanceUsd = credits;
    summary.push(`Credits: $${credits.toFixed(2)}`);
  }

  if (
    /using\s+credits|extra\s+usage\s+(?:is\s+)?active|overflow\s+active/i.test(text) ||
    (patch.fiveHourUsedPercent === 100 && credits !== null && credits > 0)
  ) {
    patch.usingCreditsOverride = true;
    summary.push('Using Credits');
  } else if (patch.fiveHourUsedPercent !== undefined || patch.subQuotas) {
    // A new reading without overflow ends an earlier pasted one
    patch.usingCreditsOverride = null;
  }

  return { patch, summary };
}
