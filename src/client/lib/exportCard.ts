import type { DashboardResponse } from '../../shared/types.js';
import { formatCurrency, formatTokens } from './format.js';

export type CardFormat = 'landscape' | 'square';

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function renderUsageCardToCanvas(
  canvas: HTMLCanvasElement,
  data: DashboardResponse,
  format: CardFormat,
  privacyShield: boolean,
): void {
  const isSquare = format === 'square';
  const W = isSquare ? 1080 : 1200;
  const H = isSquare ? 1080 : 630;
  const dpr = 2;

  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(dpr, dpr);

  // Obsidian background
  ctx.fillStyle = '#09090B';
  ctx.fillRect(0, 0, W, H);

  // Subtle architectural grid dots
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let gx = 48; gx < W; gx += 36) {
    for (let gy = 48; gy < H; gy += 36) {
      ctx.fillRect(gx, gy, 1.5, 1.5);
    }
  }

  // Outer card frame
  const pad = isSquare ? 56 : 48;
  roundRect(ctx, pad, pad, W - pad * 2, H - pad * 2, 24);
  ctx.fillStyle = '#111114';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const innerX = pad + 44;
  const innerW = W - (pad + 44) * 2;
  let y = pad + 54;

  // Header row
  ctx.fillStyle = '#34D399';
  roundRect(ctx, innerX, y - 16, 12, 12, 3);
  ctx.fill();

  ctx.fillStyle = '#FAFAFA';
  ctx.font = '600 26px Inter, system-ui, sans-serif';
  ctx.fillText('tokendeck', innerX + 22, y);

  ctx.fillStyle = '#71717A';
  ctx.font = '500 15px "JetBrains Mono", monospace';
  const badgeText = data.mode === 'demo' ? 'DEMO SNAPSHOT · 7D SUMMARY' : 'LOCAL-FIRST · 7D SUMMARY';
  const bw = ctx.measureText(badgeText).width;
  ctx.fillText(badgeText, innerX + innerW - bw, y - 2);

  y += isSquare ? 68 : 48;

  // Hero stat: API-equivalent value
  ctx.fillStyle = '#A1A1AA';
  ctx.font = '500 16px Inter, system-ui, sans-serif';
  ctx.fillText('WEEKLY API-EQUIVALENT VALUE SAVED', innerX, y);
  y += isSquare ? 72 : 62;

  ctx.fillStyle = '#FAFAFA';
  ctx.font = `600 ${isSquare ? 72 : 62}px "JetBrains Mono", monospace`;
  const heroVal = formatCurrency(data.summary.totalApiValue7dUsd, privacyShield);
  ctx.fillText(heroVal, innerX, y);

  // Secondary savings pill
  const monthlyVal = formatCurrency(data.summary.totalNetSavingsMonthlyUsd, privacyShield);
  ctx.fillStyle = '#34D399';
  ctx.font = '500 19px "JetBrains Mono", monospace';
  const heroWidth = ctx.measureText(heroVal).width;
  ctx.fillText(`~${monthlyVal}/mo est. saved`, innerX + heroWidth + 24, y - 8);

  y += isSquare ? 54 : 38;

  // Divider
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(innerX, y);
  ctx.lineTo(innerX + innerW, y);
  ctx.stroke();

  y += isSquare ? 44 : 32;

  // Provider weekly split
  const providers = data.providers;
  const maxApi = Math.max(1, ...providers.map((p) => p.apiValue7dUsd));
  const rowGap = isSquare ? 78 : 54;

  const leftColW = isSquare ? innerW : innerW * 0.56;

  ctx.fillStyle = '#71717A';
  ctx.font = '500 13px "JetBrains Mono", monospace';
  ctx.fillText('POOL BREAKDOWN', innerX, y);
  y += isSquare ? 36 : 26;

  const listStartY = y;
  providers.forEach((p, i) => {
    const ry = listStartY + i * rowGap;
    ctx.fillStyle = '#FAFAFA';
    ctx.font = `600 ${isSquare ? 22 : 18}px Inter, system-ui, sans-serif`;
    ctx.fillText(p.name, innerX, ry);

    const poolTag = p.poolType === 'shared' ? 'Shared' : 'Independent';
    ctx.fillStyle = '#71717A';
    ctx.font = `500 ${isSquare ? 14 : 12}px "JetBrains Mono", monospace`;
    ctx.fillText(poolTag, innerX + ctx.measureText(p.name).width + (isSquare ? 36 : 16), ry - 2);

    const rightLabel = privacyShield
      ? `${p.fiveHour.usedPercent ?? 0}% used`
      : `${formatCurrency(p.apiValue7dUsd, false)} · ${p.tokens7d.total > 0 ? formatTokens(p.tokens7d.total) : `${p.sessionCount7d} sess`}`;
    ctx.fillStyle = '#D4D4D8';
    ctx.font = `500 ${isSquare ? 17 : 14}px "JetBrains Mono", monospace`;
    const rlw = ctx.measureText(rightLabel).width;
    ctx.fillText(rightLabel, innerX + leftColW - rlw, ry);

    const barY = ry + (isSquare ? 16 : 11);
    const barH = isSquare ? 12 : 9;
    roundRect(ctx, innerX, barY, leftColW, barH, barH / 2);
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.fill();

    const ratio = p.apiValue7dUsd > 0 ? Math.max(0.06, p.apiValue7dUsd / maxApi) : 0.04;
    const fillColor =
      p.status === 'credits' || p.status === 'depleted'
        ? '#F87171'
        : p.status === 'warning'
          ? '#FBBF24'
          : '#34D399';
    roundRect(ctx, innerX, barY, leftColW * ratio, barH, barH / 2);
    ctx.fillStyle = fillColor;
    ctx.fill();
  });

  // Right column (landscape) or lower section (square): 7-day bars + top model
  const chartX = isSquare ? innerX : innerX + leftColW + 44;
  const chartW = isSquare ? innerW : innerW - leftColW - 44;
  const chartTopY = isSquare ? listStartY + providers.length * rowGap + 24 : listStartY - 26;
  const chartH = isSquare ? 190 : 185;

  ctx.fillStyle = '#71717A';
  ctx.font = '500 13px "JetBrains Mono", monospace';
  ctx.fillText('7-DAY INTENSITY', chartX, chartTopY);

  // Aggregate 7 daily totals
  const dailyTotals = [0, 1, 2, 3, 4, 5, 6].map((idx) =>
    providers.reduce((sum, p) => sum + (p.daily7d[idx]?.apiValueUsd || p.daily7d[idx]?.sessions || 0), 0),
  );
  const maxDay = Math.max(1, ...dailyTotals);
  const barGap = 14;
  const singleW = (chartW - barGap * 6) / 7;
  const baseLineY = chartTopY + chartH;

  dailyTotals.forEach((val, idx) => {
    const bx = chartX + idx * (singleW + barGap);
    const bh = Math.max(8, (val / maxDay) * (chartH - 34));
    roundRect(ctx, bx, baseLineY - bh, singleW, bh, 6);
    ctx.fillStyle = val / maxDay > 0.7 ? '#34D399' : val > 0 ? 'rgba(52,211,153,0.45)' : 'rgba(255,255,255,0.08)';
    ctx.fill();

    const dateStr = providers[0]?.daily7d[idx]?.date ?? '';
    const dayLabel = dateStr ? dateStr.slice(5) : `D${idx + 1}`;
    ctx.fillStyle = '#71717A';
    ctx.font = '500 12px "JetBrains Mono", monospace';
    const dw = ctx.measureText(dayLabel).width;
    ctx.fillText(dayLabel, bx + (singleW - dw) / 2, baseLineY + 22);
  });

  // Top model chip
  const chipY = baseLineY + (isSquare ? 64 : 52);
  const totalTokens = providers.reduce((s, p) => s + p.tokens7d.total, 0);
  ctx.fillStyle = '#A1A1AA';
  ctx.font = '500 14px "JetBrains Mono", monospace';
  const metaLine = `TOP MODEL  ${data.summary.topModel ?? 'multi-model'}   ·   7D TOKENS  ${formatTokens(totalTokens)}`;
  ctx.fillText(metaLine, isSquare ? innerX : chartX, chipY);

  // Footer watermark
  const footerY = H - pad - 30;
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.beginPath();
  ctx.moveTo(innerX, footerY - 26);
  ctx.lineTo(innerX + innerW, footerY - 26);
  ctx.stroke();

  ctx.fillStyle = '#71717A';
  ctx.font = '500 14px "JetBrains Mono", monospace';
  ctx.fillText('100% local · zero cloud telemetry', innerX, footerY);

  const handle = data.settings.githubHandle || 'myofficeyura';
  const watermark = `github.com/${handle}/tokendeck`;
  const ww = ctx.measureText(watermark).width;
  ctx.fillStyle = '#A1A1AA';
  ctx.fillText(watermark, innerX + innerW - ww, footerY);
}
