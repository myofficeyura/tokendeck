import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { MeterStyle } from '../src/client/components/Meters.tsx';
import { QuotaBar } from '../src/client/components/QuotaBar.tsx';

const now = Date.UTC(2026, 11, 26, 12);
const render = (meterStyle: MeterStyle, usedPercent: number | null, resetsInMinutes: number | null) =>
  renderToStaticMarkup(
    createElement(QuotaBar, {
      meterStyle,
      label: '5-hour',
      usedPercent,
      resetsAt: resetsInMinutes === null ? null : new Date(now + resetsInMinutes * 60_000).toISOString(),
      windowMinutes: 300,
      nowMs: now,
      privacyShield: false,
    }),
  );

test('the gauge needle and the bar show the same usage and time', () => {
  // 25% used, half of the 5 hours gone. The dial runs from -120 to 120 degrees
  const gauge = render('gauge', 25, 150);
  assert.match(gauge, /<path d="M -5[^>]*rotate\(-60deg\)/);
  assert.match(gauge, /<g [^>]*rotate\(0deg\)/);
  assert.match(gauge, />25%</);
  const bars = render('bars', 25, 150);
  assert.match(bars, /width:25%/);
  assert.match(bars, /left:50%/);
  assert.match(bars, />25%</);
});

test('unknown usage has no needle, no fill and no number', () => {
  const gauge = render('gauge', null, null);
  assert.doesNotMatch(gauge, /<path d="M -5|\d%/);
  assert.match(gauge, /stroke-dasharray:0 100/);
  assert.match(gauge, /aria-label="Usage unknown"/);
  assert.match(render('bars', null, null), /width:0%.*Waiting for live data/s);
});
