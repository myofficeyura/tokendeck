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

  ctx.fillStyle = '#09090B';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let gx = 48; gx < W; gx += 36) {
    for (let gy = 48; gy < H; gy += 36) {
      ctx.fillRect(gx, gy, 1.5, 1.5);
    }
  }

  const pad = isSquare ? 54 : 46;
  roundRect(ctx, pad, pad, W - pad * 2, H - pad * 2, 26);
  ctx.fillStyle = '#111114';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const innerX = pad + 52;
  const innerW = W - (pad + 52) * 2;
  let y = pad + 60;

  // Brand row
  ctx.fillStyle = '#34D399';
  roundRect(ctx, innerX, y - 17, 14, 14, 4);
  ctx.fill();

  ctx.fillStyle = '#FAFAFA';
  ctx.font = '600 30px Inter, system-ui, sans-serif';
  ctx.fillText('tokendeck', innerX + 26, y);

  ctx.fillStyle = '#71717A';
  ctx.font = '500 14px "JetBrains Mono", monospace';
  const badgeText = data.mode === 'demo' ? 'DEMO SNAPSHOT' : 'LIFETIME + LIVE QUOTAS';
  const bw = ctx.measureText(badgeText).width;
  ctx.fillText(badgeText, innerX + innerW - bw, y - 2);

  // Total Lifetime Tokens & Sessions Hero
  const totalTokens = data.providers.reduce((sum, p) => sum + p.tokensLifetime.total, 0);
  const totalSessions = data.providers.reduce((sum, p) => sum + p.sessionCountLifetime, 0);

  y += isSquare ? 78 : 54;
  ctx.fillStyle = '#71717A';
  ctx.font = '500 14px "JetBrains Mono", monospace';
  ctx.fillText('TOTAL LIFETIME USAGE', innerX, y);

  y += isSquare ? 70 : 54;
  ctx.fillStyle = '#FAFAFA';
  ctx.font = `600 ${isSquare ? 68 : 50}px "JetBrains Mono", monospace`;
  const tokStr = `${formatTokens(totalTokens)} tok`;
  ctx.fillText(tokStr, innerX, y);

  const tokW = ctx.measureText(tokStr).width;
  ctx.fillStyle = '#34D399';
  ctx.font = `500 ${isSquare ? 28 : 22}px "JetBrains Mono", monospace`;
  ctx.fillText(`·  ${totalSessions} sessions`, innerX + tokW + 22, y - 6);

  y += isSquare ? 48 : 30;
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  ctx.moveTo(innerX, y);
  ctx.lineTo(innerX + innerW, y);
  ctx.stroke();

  // Per-agent rows: Name + Lifetime Tokens & Sessions + % left bar
  y += isSquare ? 66 : 48;
  const rowGap = isSquare ? 185 : 98;
  data.providers.forEach((p, idx) => {
    const ry = y + idx * rowGap;
    const leftPct = p.fiveHour.usedPercent === null ? null : Math.max(0, 100 - p.fiveHour.usedPercent);
    const barColor =
      p.status === 'credits' || p.status === 'depleted'
        ? '#F87171'
        : p.status === 'warning'
          ? '#FBBF24'
          : '#34D399';

    ctx.fillStyle = '#FAFAFA';
    ctx.font = `600 ${isSquare ? 32 : 24}px Inter, system-ui, sans-serif`;
    ctx.fillText(p.name, innerX, ry);

    // Tokens & sessions directly under the agent name
    ctx.fillStyle = '#A1A1AA';
    ctx.font = `500 ${isSquare ? 20 : 15}px "JetBrains Mono", monospace`;
    ctx.fillText(
      `${formatTokens(p.tokensLifetime.total)} tokens  ·  ${p.sessionCountLifetime} sessions`,
      innerX,
      ry + (isSquare ? 34 : 24),
    );

    const metric = p.credits.usingCredits
      ? `${formatCurrency(p.credits.balanceUsd, privacyShield)} credits`
      : leftPct === null
        ? p.syncLabel
        : `${leftPct}% left`;
    ctx.fillStyle = barColor;
    ctx.font = `600 ${isSquare ? 36 : 26}px "JetBrains Mono", monospace`;
    const mw = ctx.measureText(metric).width;
    ctx.fillText(metric, innerX + innerW - mw, ry + 6);

    const barY = ry + (isSquare ? 60 : 40);
    const barH = isSquare ? 16 : 11;
    roundRect(ctx, innerX, barY, innerW, barH, barH / 2);
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.fill();

    if (leftPct !== null && leftPct > 0) {
      roundRect(ctx, innerX, barY, (innerW * leftPct) / 100, barH, barH / 2);
      ctx.fillStyle = barColor;
      ctx.fill();
    }
  });

  const footerY = H - pad - 34;
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.beginPath();
  ctx.moveTo(innerX, footerY - 28);
  ctx.lineTo(innerX + innerW, footerY - 28);
  ctx.stroke();

  ctx.fillStyle = '#71717A';
  ctx.font = '500 14px "JetBrains Mono", monospace';
  ctx.fillText('100% local · zero logins · zero cloud', innerX, footerY);

  const handle = data.settings.githubHandle || 'myofficeyura';
  const watermark = `github.com/${handle}/tokendeck`;
  const ww = ctx.measureText(watermark).width;
  ctx.fillStyle = '#A1A1AA';
  ctx.fillText(watermark, innerX + innerW - ww, footerY);
}
