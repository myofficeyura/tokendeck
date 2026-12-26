import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeBarPacing } from '../src/shared/pacing.js';
import { parseSmartPaste } from '../src/shared/smartPaste.js';
import type { LocalAdapterScanResult, ProviderManualState } from '../src/shared/types.js';
import { mergeProvider } from '../src/server/services/dashboard.js';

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
  const fiveHour = (used: number, resetsAt: string, updatedAt: string, manual: ProviderManualState = {}) => {
    const scan = {
      providerId: 'anthropic',
      exactFiveHour: { usedPercent: used, resetsAt, windowMinutes: 300 },
      exactUpdatedMs: Date.parse(updatedAt),
    } as LocalAdapterScanResult;
    const settings = { warningThresholdPercent: 85 } as never;
    return mergeProvider(scan, { version: 2, settings, manual: { anthropic: manual } }, now).fiveHour.usedPercent;
  };
  const paste = { fiveHourUsedPercent: 90, fiveHourResetsAt: inHours(2), updatedAt: inHours(-1) };
  assert.equal(fiveHour(5, inHours(3), inHours(-2)), 5);
  assert.equal(fiveHour(5, inHours(-1), inHours(-2)), 0);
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
  assert.deepEqual(weekly({ usedPercent: 60, resetsAt: inHours(-178) }), [0, inHours(158)]);
  assert.deepEqual(weekly(null, paste), [2, null]);
  assert.deepEqual(weekly({ usedPercent: 60, resetsAt: inHours(-10) }, {}, 'openai'), [0, null]);
});
