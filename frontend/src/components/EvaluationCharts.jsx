const DEFAULT_COLORS = ['#18181b', '#6366f1', '#3b82f6', '#8b5cf6', '#64748b', '#a855f7'];

function metricLabel(value, format) {
  if (value == null || !Number.isFinite(Number(value))) return 'Not available';
  return format ? format(Number(value)) : `${(Number(value) * 100).toFixed(1)}%`;
}

export function HorizontalBarChart({ title, description, data, max = 1, format, color = '#18181b' }) {
  return <figure className="surface-card surface-card-hover rounded-2xl p-5 sm:p-6">
    <figcaption><h3 className="text-base font-semibold text-slate-950">{title}</h3>{description && <p className="mt-1 text-sm leading-5 text-slate-600">{description}</p>}</figcaption>
    <div className="mt-5 space-y-4">{data.map((item, index) => {
      const value = typeof item.value === 'number' && Number.isFinite(item.value) ? Math.max(0, item.value) : null;
      const width = value == null ? 0 : Math.min(100, (value / max) * 100);
      return <div key={`${item.label}-${index}`} className="grid grid-cols-[minmax(96px,1.1fr)_minmax(70px,2fr)_auto] items-center gap-3">
        <span className="truncate text-sm text-slate-700" title={item.label}>{item.label}</span>
        <span className="h-3 overflow-hidden rounded-full bg-slate-100" aria-hidden="true"><span className="block h-full rounded-full transition-all" style={{ width: `${width}%`, backgroundColor: item.color || color }} /></span>
        <strong className="min-w-[58px] text-right text-sm tabular-nums text-slate-900">{metricLabel(value, format)}</strong>
      </div>;
    })}</div>
    <div className="mt-4 flex justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-400"><span>0</span><span>{metricLabel(max, format)}</span></div>
  </figure>;
}

export function ColumnChart({ title, description, data, format }) {
  const width = 640;
  const height = 270;
  const left = 44;
  const right = 14;
  const top = 18;
  const bottom = 62;
  const plotHeight = height - top - bottom;
  const plotWidth = width - left - right;
  const step = plotWidth / Math.max(data.length, 1);
  const barWidth = Math.min(48, step * 0.58);
  const tickValues = [0, 0.25, 0.5, 0.75, 1];
  const valueText = (value) => metricLabel(value, format);

  return <figure className="surface-card surface-card-hover rounded-2xl p-5 sm:p-6">
    <figcaption><h3 className="text-base font-semibold text-slate-950">{title}</h3>{description && <p className="mt-1 text-sm leading-5 text-slate-600">{description}</p>}</figcaption>
    <div className="mt-3 overflow-x-auto">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto min-w-[500px] w-full" role="img" aria-label={`${title}: ${data.map((item) => `${item.label} ${item.value == null ? 'not available' : valueText(item.value)}`).join(', ')}`}>
        {tickValues.map((tick) => {
          const y = top + plotHeight * (1 - tick);
          return <g key={tick}><line x1={left} x2={width - right} y1={y} y2={y} stroke="#e8eeeb" strokeDasharray={tick === 0 ? undefined : '3 5'} /><text x={left - 8} y={y + 4} textAnchor="end" fill="#82908a" fontSize="11">{Math.round(tick * 100)}</text></g>;
        })}
        {data.map((item, index) => {
          const value = typeof item.value === 'number' && Number.isFinite(item.value) ? Math.max(0, Math.min(1, item.value)) : null;
          const x = left + step * index + (step - barWidth) / 2;
          const barHeight = value == null ? 0 : plotHeight * value;
          const y = top + plotHeight - barHeight;
          return <g key={`${item.label}-${index}`}><title>{`${item.label}: ${value == null ? 'not available' : valueText(value)}`}</title>{value != null ? <rect x={x} y={y} width={barWidth} height={Math.max(1, barHeight)} rx="6" fill={item.color || DEFAULT_COLORS[index % DEFAULT_COLORS.length]} /> : <rect x={x} y={top + plotHeight - 3} width={barWidth} height="3" rx="1.5" fill="#cbd5d1" />}<text x={x + barWidth / 2} y={Math.max(13, y - 7)} textAnchor="middle" fill="#34433d" fontSize="11" fontWeight="600">{value == null ? '—' : valueText(value)}</text><text x={x + barWidth / 2} y={height - 28} textAnchor="middle" fill="#64716b" fontSize="11">{item.shortLabel || item.label}</text></g>;
        })}
      </svg>
    </div>
  </figure>;
}

export function PipelineChart({ title, description, data }) {
  const maximum = Math.max(1, ...data.map((item) => Number(item.value) || 0));
  return <figure className="surface-card surface-card-hover rounded-2xl p-5 sm:p-6">
    <figcaption><h3 className="text-base font-semibold text-slate-950">{title}</h3>{description && <p className="mt-1 text-sm leading-5 text-slate-600">{description}</p>}</figcaption>
    <div className="mt-5 space-y-4">{data.map((item, index) => {
      const width = Math.max(2, ((Number(item.value) || 0) / maximum) * 100);
      return <div key={item.label}><div className="mb-1.5 flex items-center justify-between gap-3"><span className="text-sm text-slate-700">{index + 1}. {item.label}</span><strong className="text-sm tabular-nums text-slate-900">{Number(item.value || 0).toLocaleString()}</strong></div><div className="h-5 overflow-hidden rounded-md bg-slate-100"><div className="h-full rounded-md bg-gradient-to-r from-[#18181b] to-[#6366f1] transition-all duration-700" style={{ width: `${width}%` }} /></div></div>;
    })}</div>
  </figure>;
}
