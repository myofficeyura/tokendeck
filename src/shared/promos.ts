import type { ActivePromoView, PromoRule, ProviderId } from './types.js';

export const DEFAULT_PROMOS: PromoRule[] = [
  {
    id: 'anthropic-holiday-2026',
    providerId: 'anthropic',
    label: 'Holiday 2x Promo',
    multiplier: 2,
    // Dec 21, 2026 11:00 AM PT -> Jan 3, 2027 4:00 PM PT
    startsAt: '2026-12-21T19:00:00Z',
    endsAt: '2027-01-04T00:00:00Z',
    enabled: true,
  },
];

export function getActivePromo(
  providerId: ProviderId,
  promos: PromoRule[],
  nowMs = Date.now(),
): ActivePromoView | null {
  let best: ActivePromoView | null = null;

  for (const promo of promos) {
    if (!promo.enabled || promo.providerId !== providerId) continue;
    if (!Number.isFinite(promo.multiplier) || promo.multiplier <= 1) continue;

    const startMs = Date.parse(promo.startsAt);
    const endMs = Date.parse(promo.endsAt);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;
    if (nowMs < startMs || nowMs >= endMs) continue;

    if (!best || promo.multiplier > best.multiplier) {
      best = {
        id: promo.id,
        label: promo.label,
        multiplier: promo.multiplier,
        endsAt: new Date(endMs).toISOString(),
      };
    }
  }

  return best;
}

export function isPromoExpired(promo: PromoRule, nowMs = Date.now()): boolean {
  const endMs = Date.parse(promo.endsAt);
  return Number.isFinite(endMs) && nowMs >= endMs;
}
