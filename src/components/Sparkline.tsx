export function Sparkline({
  values,
  label,
  height = 32,
}: {
  values: number[];
  label: string;
  height?: number;
}) {
  if (values.length < 2) {
    return (
      <div
        className="flex items-center text-xs text-slate-400 dark:text-slate-500"
        style={{ height }}
        aria-label={`${label} : historique insuffisant`}
      >
        Historique insuffisant
      </div>
    );
  }

  const width = 160;
  const pad = 3;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;

  const points = values.map((v, idx) => {
    const x = pad + (idx / (values.length - 1)) * (width - pad * 2);
    const y = height - pad - ((v - min) / span) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const polylinePoints = points.join(' ');
  const firstPoint = points[0];
  const lastPoint = points[points.length - 1];
  const areaPoints = `${firstPoint.split(',')[0]},${height} ${polylinePoints} ${lastPoint.split(',')[0]},${height}`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full overflow-visible text-blue-600 dark:text-blue-400"
      style={{ height }}
      role="img"
      aria-label={label}
    >
      <polygon points={areaPoints} fill="currentColor" fillOpacity={0.1} />
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={polylinePoints}
      />
    </svg>
  );
}
