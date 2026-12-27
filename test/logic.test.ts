import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeBarPacing } from '../src/shared/pacing.js';
import { parseSmartPaste } from '../src/shared/smartPaste.js';
import type { AppSettings, LocalAdapterScanResult, ProviderManualState } from '../src/shared/types.js';
import { furthestWindow } from '../src/server/adapters/claude.js';
import { mergeProvider } from '../src/server/services/dashboard.js';
import { addReading, measureSpeed } from '../src/server/services/speed.js';
import { buildDemoDashboard } from '../src/server/demo.js';
import { takeSpeedWarnings } from '../src/client/lib/speedWarnings.js';

const now = new Date(2026, 11, 26, 12, 0).getTime(); // a Saturday, local time
const inHours = (h: number) => new Date(now + h * 3_600_000).toISOString();

test('Smart Paste reads 5h and weekly usage with their resets', () => {
  const read = (text: string) => parseSmartPaste(text, 'anthropic', now).patch;
  assert.deepEqual(read('5h 13% used resets in 2h · Weekly 41% Resets Tue 11:00 PM'), {
    fiveHourUsedPercent: 13,
    fiveHourResetsAt: inHours(2),
    weeklyUsedPercent: 41,
    weeklyResetsAt: inHours(83),
    usingCreditsOverride: null,
  });
  assert.equal(read('Weekly 41% used resets in 5h').fiveHourUsedPercent, undefined);
  assert.equal(read('5h 13% weekly 9% left').weeklyUsedPercent, 91);
  assert.equal(read('5h 100% used, credits $1,234.50').usingCreditsOverride, true);
  assert.deepEqual(read('hello world'), {});
});

test('pace marker, ETA and under-pace warning', () => {
  const pace = (usedPercent: number, resetsAt: string | null) =>
    computeBarPacing({ usedPercent, resetsAt, windowMinutes: 300, nowMs: now });
  assert.equal(pace(50, inHours(4)).etaMinutesToFull, 60);
  assert.equal(pace(30, inHours(1)).underpaceWarning, true);
  assert.equal(pace(0, null).elapsedPercent, null);
});

test('live data, pasted data and expired windows merge correctly', () => {
  const fiveHour = (
    used: number,
    resetsAt: string,
    updatedAt: string,
    manual: ProviderManualState = {},
    providerId = 'anthropic',
  ) => {
    const scan = {
      providerId,
      exactFiveHour: { usedPercent: used, resetsAt, windowMinutes: 300 },
      exactUpdatedMs: Date.parse(updatedAt),
    } as LocalAdapterScanResult;
    const settings = { warningThresholdPercent: 85 } as never;
    return mergeProvider(scan, { version: 2, settings, manual: { [providerId]: manual } }, now).fiveHour.usedPercent;
  };
  const paste = { fiveHourUsedPercent: 90, fiveHourResetsAt: inHours(2), updatedAt: inHours(-1) };
  assert.equal(fiveHour(5, inHours(3), inHours(-2)), 5);
  // Codex logs its use here, so nothing newer means nothing used; Claude can be used where no log shows it
  assert.equal(fiveHour(5, inHours(-1), inHours(-2), {}, 'openai'), 0);
  assert.equal(fiveHour(5, inHours(-1), inHours(-2)), null);
  assert.equal(fiveHour(5, inHours(3), inHours(-2), paste), 90);
  assert.equal(fiveHour(5, inHours(3), inHours(0), paste), 5);
  assert.equal(fiveHour(5, inHours(3), inHours(-2), { ...paste, fiveHourResetsAt: inHours(-0.5) }), 5);
});

test('Claude weekly keeps its reset when the winning reading has none', () => {
  const weekly = (
    exactWeekly: { usedPercent: number; resetsAt: string | null } | null,
    manual: ProviderManualState = {},
    providerId = 'anthropic',
  ) => {
    const scan = { providerId, exactFiveHour: null, exactWeekly, exactUpdatedMs: now } as LocalAdapterScanResult;
    const settings = { warningThresholdPercent: 85 } as never;
    const { usedPercent, resetsAt } = mergeProvider(scan, { version: 2, settings, manual: { [providerId]: manual } }, now).weekly;
    return [usedPercent, resetsAt];
  };
  const paste = { weeklyUsedPercent: 2, updatedAt: inHours(1) };
  assert.deepEqual(weekly({ usedPercent: 2, resetsAt: inHours(100) }), [2, inHours(100)]);
  assert.deepEqual(weekly({ usedPercent: 2, resetsAt: null }, { weeklyResetsAt: inHours(100) }), [2, inHours(100)]);
  assert.deepEqual(weekly({ usedPercent: 60, resetsAt: inHours(-10) }, paste), [2, inHours(158)]);
  assert.deepEqual(weekly({ usedPercent: 60, resetsAt: inHours(-178) }), [null, null]);
  assert.deepEqual(weekly(null, paste), [2, null]);
  assert.deepEqual(weekly({ usedPercent: 60, resetsAt: inHours(-10) }, {}, 'openai'), [0, null]);
});

test('pasted credits use ends with its window', () => {
  const scan = { providerId: 'anthropic', exactFiveHour: null, exactUpdatedMs: 0 } as LocalAdapterScanResult;
  const settings = { warningThresholdPercent: 85 } as never;
  const usingCredits = (fiveHourResetsAt: string | null) => {
    const manual = { fiveHourUsedPercent: 100, fiveHourResetsAt, usingCreditsOverride: true, updatedAt: inHours(-3) };
    return mergeProvider(scan, { version: 2, settings, manual: { anthropic: manual } }, now).credits.usingCredits;
  };
  assert.equal(usingCredits(inHours(1)), true);
  assert.equal(usingCredits(null), true);
  assert.equal(usingCredits(inHours(-1)), false);
});

test('a pasted reading outlives an old Antigravity one', () => {
  const scan = {
    providerId: 'antigravity',
    exactFiveHour: null,
    exactWeekly: null,
    exactSubQuotas: [{ id: 'gemini', usedPercent: 10, resetsAt: inHours(3), weeklyUsedPercent: null, weeklyResetsAt: null }],
    exactUpdatedMs: now - 2 * 3_600_000,
  } as unknown as LocalAdapterScanResult;
  const settings = { warningThresholdPercent: 85 } as never;
  const manual = { antigravity: { subQuotas: { gemini: { usedPercent: 60, resetsAt: inHours(3) } }, updatedAt: inHours(-1) } };
  assert.equal(mergeProvider(scan, { version: 2, settings, manual }, now).subQuotas![0].usedPercent, 60);
});

test('a newer Claude hook reading only moves the CLI reading forward', () => {
  const window = (usedPercent: number, resetsAt: string | null) => ({ usedPercent, resetsAt, windowMinutes: 300 });
  const used = (cli: ReturnType<typeof window> | null, hook: ReturnType<typeof window> | null) =>
    furthestWindow(cli, hook, now)?.usedPercent;
  assert.equal(used(window(40, inHours(2)), window(43, inHours(2.001))), 43);
  assert.equal(used(window(40, inHours(2)), window(5, inHours(2))), 40); // an idle session's old numbers
  assert.equal(used(window(40, inHours(-0.1)), window(2, inHours(4.9))), 2);
  assert.equal(used(window(0, null), window(90, inHours(-1))), 0);
  assert.equal(used(window(0, null), window(1, inHours(4.9))), 1);
  assert.equal(used(null, window(7, inHours(1))), 7);
});

test('speed is how fast the limit went lately: 1 uses exactly 100% in one window', () => {
  const start = now;
  let readings: Array<[number, number]> = [];
  const speedAt = (minute: number, percent: number, windowMinutes = 300) => {
    readings = addReading(readings, [start + minute * 60_000, percent], start);
    return Number(measureSpeed(readings, start, windowMinutes).toFixed(3));
  };
  assert.equal(speedAt(30, 10), 1); // 10% in the first 30 minutes of 5 hours, nothing known in between
  assert.equal(speedAt(35, 20), 3.5); // The last 10 minutes used 11.67%, and 3.33% is the normal speed
  assert.equal(speedAt(38, 20), 3.2); // Slowing down as the pause grows
  assert.equal(speedAt(45, 20), 0);
  assert.equal(speedAt(105, 20), 0);
  assert.equal(readings.length, 3); // A pause keeps only its first and last reading
  assert.equal(speedAt(165, 40), 1); // After a gap: the average since the last reading

  // A weekly limit is measured over a day: 20% on the second day is 1.4 times the even seventh
  readings = [];
  speedAt(1440, 5, 10080);
  assert.equal(speedAt(2880, 25, 10080), 1.4);

  // Readings of an earlier window do not count
  assert.deepEqual(addReading([[now - 1, 80], [now + 1, 90]], [now + 2, 3], now), [[now + 2, 3]]);
});

test('a limit running out too fast is warned about once, until it is back at the normal speed', () => {
  const { providers } = buildDemoDashboard({} as AppSettings);
  const nowMs = Date.now() + 1000; // Off the exact minute, so the countdowns do not depend on the millisecond
  const gemini = providers[2].subQuotas![0]; // 86% used, 72 minutes to the reset
  const warned = new Set<string>();
  const titlesAt = (speed: number | null) => {
    gemini.speed = speed;
    return takeSpeedWarnings(providers, warned, nowMs).map((w) => w.title);
  };

  gemini.speed = 1.7;
  assert.deepEqual(takeSpeedWarnings(providers, warned, nowMs), [
    // Its 5-hour limit is already used up, so only the weekly one counts
    { title: 'Claude Code is going too fast', body: 'At 1.6× speed the weekly limit runs out in ~23h 6m. Resets in 2d 23h.' },
    { title: 'Antigravity is going too fast', body: 'At 1.7× speed the Gemini Models 5-hour limit runs out in ~25m. Resets in 1h 11m.' },
  ]);
  for (const speed of [1.8, 1.4, 1.6, null, 1.6]) assert.deepEqual(titlesAt(speed), []);
  assert.deepEqual(titlesAt(0.9), []);
  assert.deepEqual(titlesAt(1.4), []); // Fast, but the needle is not in the red yet
  assert.deepEqual(titlesAt(1.5), ['Antigravity is going too fast']);

  // Fast right before the reset: the limit lasts until then
  titlesAt(0);
  gemini.resetsAt = new Date(nowMs + 5 * 60_000).toISOString();
  assert.deepEqual(titlesAt(1.9), []);
});
