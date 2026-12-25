interface SparklineProps {
  data: number[];
  color?: string;
}

export function Sparkline({ data, color = '#34D399' }: SparklineProps) {
  const values = data.length > 0 ? data : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const max = Math.max(1, ...values);
  const w = 120;
  const h = 24;
  const stepX = values.length > 1 ? w / (values.length - 1) : w;

  const points = values.map((v, i) => {
    const x = i * stepX;
    const y = h - 3 - (v / max) * (h - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const pathD = `M ${points.join(' L ')}`;
  const areaD = `${pathD} L ${w},${h} L 0,${h} Z`;
  const hasActivity = values.some((v) => v > 0);

  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      {hasActivity && <path d={areaD} fill={color} fillOpacity={0.12} />}
      <path
        d={pathD}
        fill="none"
        stroke={hasActivity ? color : 'rgba(255,255,255,0.16)'}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
