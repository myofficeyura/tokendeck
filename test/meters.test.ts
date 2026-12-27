import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { MeterStyle } from '../src/client/components/Meters.tsx';
import { QuotaBar } from '../src/client/components/QuotaBar.tsx';

const now = Date.UTC(2026, 11, 26, 12);
const render = (
  meterStyle: MeterStyle,
  usedPercent: number | null,
  resetsInMinutes: number | null,
  speed: number | null,
) =>
  renderToStaticMarkup(
    createElement(QuotaBar, {
      meterStyle,
      label: '5-hour',
      usedPercent,
      resetsAt: resetsInMinutes === null ? null : new Date(now + resetsInMinutes * 60_000).toISOString(),
      windowMinutes: 300,
      speed,
      nowMs: now,
      privacyShield: false,
    }),
  );

test('both looks show the usage, the time passed and the speed', () => {
  // 25% used, half of the 5 hours gone, at 1.5x speed. The dial runs from -120 to 120 degrees
  const gauge = render('gauge', 25, 150, 1.5);
  assert.match(gauge, /stroke-dasharray:25 100/);
  assert.match(gauge, /<path d="M -5[^>]*rotate\(60deg\)/);
  assert.match(gauge, /<g [^>]*rotate\(0deg\)/);
  assert.match(gauge, />25%</);
  // At that speed the other half of the window uses another 75%
  const bars = render('bars', 25, 150, 1.5);
  assert.match(bars, /width:100%.*width:25%/);
  assert.match(bars, /left:50%/);
  assert.match(bars, />25%</);
});

test('an unknown speed has no needle and no forecast', () => {
  const gauge = render('gauge', 25, 150, null);
  assert.doesNotMatch(gauge, /<path d="M -5|speed/);
  assert.match(gauge, /75% left/);
  assert.doesNotMatch(render('bars', 25, 150, null), /width:(?!25%)/);
  // Standing still is known: the needle rests at 0
  assert.match(render('gauge', 25, 150, 0), /<path d="M -5[^>]*rotate\(-120deg\)/);
});

test('unknown usage has no needle, no fill and no number', () => {
  const gauge = render('gauge', null, null, null);
  assert.doesNotMatch(gauge, /<path d="M -5|\d%/);
  assert.match(gauge, /stroke-dasharray:0 100/);
  assert.match(gauge, /aria-label="Usage unknown"/);
  assert.match(render('bars', null, null, null), /Waiting for live data.*width:0%.*width:0%/s);
});
