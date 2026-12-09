import { useQuery } from '@tanstack/react-query';
import { Activity, Clock3, Database, GitBranch, Gauge, ShieldAlert } from 'lucide-react';
import { Badge } from '../components/ui/Badge.jsx';
import { investigationApi } from '../lib/api.js';
import { formatDuration } from '../lib/utils.js';

const modalities = [
  { key: 'url', label: 'URL analysis', role: 'Heuristic URL score' },
  { key: 'html_nlp', label: 'HTML / form analysis', role: 'DOM and credential-form signals' },
  { key: 'ocr', label: 'OCR', role: 'Supporting text evidence' },
  { key: 'computer_vision', label: 'Visual candidates', role: 'Crop coordinates; brand matching unavailable' },
  { key: 'multimodal_fusion', label: 'URL / HTML fusion', role: 'Uncalibrated baseline score' },
];

function Metric({ label, value, detail, icon: Icon }) {
  return (
    <article className="rounded-xl border border-neutral-200 bg-white p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-neutral-500">{label}</p>
          <p className="mt-2 text-2xl font-semibold text-neutral-900">{value}</p>
        </div>
        <Icon className="h-4 w-4 text-primary-700" />
      </div>
      <p className="mt-2 text-xs text-neutral-500">{detail}</p>
    </article>
  );
}

function Distribution({ title, values, total, tone = 'bg-primary-600' }) {
  const entries = Object.entries(values || {}).filter(([, count]) => Number(count) > 0);
  return (
    <section className="border-t border-neutral-200 py-5 first:border-0 first:pt-0 last:pb-0">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-neutral-900">{title}</h3>
        <span className="text-xs text-neutral-500">{total} runs</span>
      </div>
      {entries.length === 0 ? (
        <p className="text-xs text-neutral-500">No measurements yet.</p>
      ) : (
        <div className="space-y-3">
          {entries.map(([label, count]) => {
            const percentage = total ? (Number(count) / total) * 100 : 0;
            return (
              <div key={label}>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="capitalize text-neutral-700">{label.replaceAll('_', ' ')}</span>
                  <span className="tabular-nums text-neutral-500">{count} · {percentage.toFixed(0)}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-sm bg-neutral-100">
                  <div className={`h-full ${tone}`} style={{ width: `${percentage}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function PerformanceMetrics() {
  const { data: response, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['investigation-metrics'],
    queryFn: investigationApi.getMetrics,
    refetchInterval: 30000,
  });
  const metrics = response?.data;
  const total = metrics?.total_investigations || 0;
  const pipeline = metrics?.latency_benchmarks?.end_to_end_pipeline;
  const graph = metrics?.graph_metrics || {};
  const latencyRows = modalities.map((modality) => ({
    ...modality,
    coverage: metrics?.modality_coverage?.[modality.key],
    latency: metrics?.latency_benchmarks?.per_modality_breakdown?.[modality.key],
  }));

  if (isLoading) {
    return <div className="p-8 text-sm text-neutral-500">Loading saved-run metrics…</div>;
  }
  if (isError || !metrics) {
    return (
      <div className="p-6 sm:p-8">
        <section className="mx-auto max-w-5xl border-l-4 border-rose-500 bg-white p-5">
          <h1 className="text-lg font-semibold text-neutral-900">Performance metrics unavailable</h1>
          <p className="mt-1 text-sm text-neutral-600">The investigation metrics endpoint could not be reached.</p>
          <button type="button" onClick={() => refetch()} className="mt-4 rounded-md bg-neutral-900 px-3 py-2 text-xs font-semibold text-white">Retry</button>
        </section>
      </div>
    );
  }

  const mean = pipeline?.count ? formatDuration(pipeline.mean_ms) : '—';
  const p95 = pipeline?.count ? `${Math.round(pipeline.p95_ms)} ms` : '—';
  const measured = pipeline?.count || 0;

  return (
    <div className="p-5 sm:p-8 lg:p-10">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-neutral-200 pb-5">
          <div>
            <p className="text-xs font-semibold uppercase text-primary-700">Operational analytics</p>
            <h1 className="mt-1 text-2xl font-semibold text-neutral-900">Performance metrics</h1>
            <p className="mt-1 text-sm text-neutral-600">Computed from saved investigation runs in this workspace.</p>
          </div>
          <div className="flex items-center gap-3">
            <Badge variant="outline">{total} saved runs</Badge>
            <button type="button" disabled={isFetching} onClick={() => refetch()} className="rounded-md border border-neutral-300 px-3 py-2 text-xs font-semibold text-neutral-700 disabled:opacity-50">{isFetching ? 'Refreshing…' : 'Refresh'}</button>
          </div>
        </header>

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric label="Investigation runs" value={total} detail="Saved reports included in this aggregation" icon={Database} />
          <Metric label="Mean end-to-end" value={mean} detail={`${measured} measured runtimes`} icon={Clock3} />
          <Metric label="P95 end-to-end" value={p95} detail="Observed 95th percentile; not a benchmark SLA" icon={Gauge} />
          <Metric label="Related matches" value={graph.total_related_matches ?? 0} detail={`${graph.average_related_matches ?? 0} per saved run`} icon={GitBranch} />
        </section>

        <section className="grid gap-5 lg:grid-cols-2">
          <div className="border-y border-neutral-200 bg-white px-5 py-5">
            <h2 className="mb-5 text-sm font-semibold text-neutral-900">Pipeline latency by module</h2>
            <div className="divide-y divide-neutral-100">
              {latencyRows.map((row) => {
                const stats = row.latency;
                const measuredLatency = stats?.count > 0;
                return (
                  <div key={row.key} className="grid grid-cols-[minmax(120px,1fr)_auto_auto] items-center gap-3 py-3 first:pt-0 last:pb-0">
                    <div>
                      <p className="text-xs font-semibold text-neutral-800">{row.label}</p>
                      <p className="mt-0.5 text-[11px] text-neutral-500">{row.role}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs tabular-nums text-neutral-800">{measuredLatency ? `${stats.mean_ms.toFixed(1)} ms` : 'No data'}</p>
                      <p className="text-[10px] text-neutral-500">mean</p>
                    </div>
                    <div className="min-w-16 text-right">
                      <p className="text-xs tabular-nums text-neutral-800">{measuredLatency ? `${stats.p95_ms.toFixed(1)} ms` : '—'}</p>
                      <p className="text-[10px] text-neutral-500">P95</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="border-y border-neutral-200 bg-white px-5 py-5">
            <h2 className="mb-5 text-sm font-semibold text-neutral-900">Module coverage</h2>
            {total === 0 ? <p className="text-xs text-neutral-500">No saved runs to measure.</p> : (
              <div className="space-y-4">
                {latencyRows.map((row) => {
                  const count = row.coverage?.count || 0;
                  const percent = row.coverage?.coverage_rate || 0;
                  return (
                    <div key={row.key}>
                      <div className="mb-1 flex justify-between text-xs">
                        <span className="text-neutral-700">{row.label}</span>
                        <span className="tabular-nums text-neutral-500">{count}/{total} · {(percent * 100).toFixed(0)}%</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-sm bg-neutral-100"><div className="h-full bg-emerald-600" style={{ width: `${percent * 100}%` }} /></div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        <section className="grid gap-5 lg:grid-cols-2">
          <div className="border-y border-neutral-200 bg-white px-5 py-5">
            <Distribution title="Verdict distribution" values={metrics.verdict_distribution} total={total} tone="bg-rose-600" />
            <Distribution title="Run status" values={metrics.status_distribution} total={total} tone="bg-primary-600" />
          </div>
          <div className="border-y border-neutral-200 bg-white px-5 py-5">
            <h2 className="mb-4 text-sm font-semibold text-neutral-900">Graph intelligence coverage</h2>
            <div className="space-y-3 text-xs">
              <div className="flex justify-between"><span className="text-neutral-600">Runs with related matches</span><strong className="tabular-nums text-neutral-900">{((graph.reports_with_graph_matches_rate || 0) * 100).toFixed(0)}%</strong></div>
              <div className="flex justify-between"><span className="text-neutral-600">Community assignment</span><strong className="tabular-nums text-neutral-900">{((graph.community_clustering_rate || 0) * 100).toFixed(0)}%</strong></div>
              <div className="flex justify-between"><span className="text-neutral-600">Temporal analysis available</span><strong className="tabular-nums text-neutral-900">{((graph.temporal_analysis_rate || 0) * 100).toFixed(0)}%</strong></div>
              <div className="flex justify-between"><span className="text-neutral-600">Temporal burst rate</span><strong className="tabular-nums text-neutral-900">{((graph.temporal_burst_rate || 0) * 100).toFixed(0)}%</strong></div>
            </div>
            <div className="mt-5 border-t border-neutral-100 pt-4">
              <p className="text-xs font-semibold text-neutral-800">Classification quality metrics</p>
              <p className="mt-1 text-xs leading-5 text-neutral-500">Accuracy, precision, recall, and calibration are not computed from these operational reports. Run a labeled, held-out evaluation before treating scores as model-performance metrics.</p>
            </div>
          </div>
        </section>

        <p className="flex items-start gap-2 border-l-2 border-amber-500 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-950">
          <Activity className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          These are live workspace measurements, not the offline benchmark report. Coverage means a module returned usable output; it does not measure accuracy.
        </p>
      </div>
    </div>
  );
}
