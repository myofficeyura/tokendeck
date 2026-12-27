import { computeBarPacing, FAST_SPEED } from '../../shared/pacing.js';
import type { ProviderView } from '../../shared/types.js';
import { formatCountdown, formatEtaMinutes } from './format.js';

function listLimits({ fiveHour, weekly, credits, subQuotas }: ProviderView) {
  if (!subQuotas) {
    return [
      { name: '5-hour', ...fiveHour, usingCredits: credits.usingCredits },
      { name: 'weekly', ...weekly },
    ];
  }
  return subQuotas.flatMap((sub) => [
    { ...sub, name: `${sub.label} 5-hour`, windowMinutes: fiveHour.windowMinutes },
    {
      name: `${sub.label} weekly`,
      usedPercent: sub.weeklyUsedPercent,
      resetsAt: sub.weeklyResetsAt,
      windowMinutes: weekly.windowMinutes,
      speed: sub.weeklySpeed,
    },
  ]);
}

/**
 * Warnings for the limits that will now run out before their reset. `warned` keeps the ones already warned
 * about: a limit leaves it at the normal speed, so a needle that trembles around the red does not warn again.
 */
export function takeSpeedWarnings(providers: ProviderView[], warned: Set<string>, nowMs: number) {
  const warnings: Array<{ title: string; body: string }> = [];
  for (const provider of providers) {
    for (const limit of listLimits(provider)) {
      const { name, speed, resetsAt } = limit;
      const key = `${provider.id} ${name}`;
      if (speed === null) continue;
      if (speed < 1) warned.delete(key);
      if (speed < FAST_SPEED || warned.has(key)) continue;

      const { etaMinutesToFull } = computeBarPacing({ ...limit, nowMs });
      if (etaMinutesToFull === null) continue;
      warned.add(key);
      warnings.push({
        title: `${provider.name} is going too fast`,
        body: `At ${speed.toFixed(1)}× speed the ${name} limit runs out in ${formatEtaMinutes(etaMinutesToFull)}. ${formatCountdown(resetsAt!, nowMs)}.`,
      });
    }
  }
  return warnings;
}
