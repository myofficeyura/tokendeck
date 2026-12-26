import type { ActivePromoView, ProviderId } from './types.js';

/** Built-in verified promos; deliberately not editable in Settings. */
const PROMOS: Array<ActivePromoView & { providerId: ProviderId; startsAt: string }> = [
  {
    providerId: 'anthropic',
    label: 'Holiday 2x Promo',
    multiplier: 2,
    // Dec 21, 2026 11:00 AM PT -> Jan 3, 2027 4:00 PM PT
    startsAt: '2026-12-21T19:00:00.000Z',
    endsAt: '2027-01-04T00:00:00.000Z',
  },
];

export function getActivePromo(providerId: ProviderId, nowMs: number): ActivePromoView | null {
  const promo = PROMOS.find(
    (p) => p.providerId === providerId && nowMs >= Date.parse(p.startsAt) && nowMs < Date.parse(p.endsAt),
  );
  return promo ? { label: promo.label, multiplier: promo.multiplier, endsAt: promo.endsAt } : null;
}
