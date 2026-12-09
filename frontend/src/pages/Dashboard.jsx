import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Activity, ArrowRight, Clock3, Database, GitBranch, Play, ShieldAlert } from 'lucide-react';
import { Badge } from '../components/ui/Badge.jsx';
import { investigationApi, graphApi } from '../lib/api.js';
import { defangUrl, formatDate, formatDuration, truncateId } from '../lib/utils.js';

function Summary({ label, value, note, icon: Icon }) {
  return (
    <article className="border-l-2 border-primary-700 bg-white px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-neutral-500">{label}</p>
        <Icon className="h-4 w-4 text-primary-700" />
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums text-neutral-950">{value}</p>
      <p className="mt-1 text-[11px] text-neutral-500">{note}</p>
    </article>
  );
}

function ServiceStatus({ label, loading, error, ready, readyText = 'Connected', detail }) {
  const state = loading ? 'Checking' : error ? 'Offline' : ready ? readyText : 'Unavailable';
  const tone = loading ? 'bg-neutral-100 text-neutral-600' : error || !ready ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700';
  return (
    <div className="flex items-center justify-between gap-3 border-b border-neutral-100 py-3 last:border-0">
      <div className="min-w-0">
        <p className="text-sm font-medium text-neutral-800">{label}</p>
        <p className="truncate text-xs text-neutral-500">{detail || 'Service health endpoint'}</p>
      </div>
      <Badge variant="outline"><span className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full ${ready && !error ? 'bg-emerald-600' : error || (!loading && !ready) ? 'bg-rose-600' : 'bg-neutral-400'}`} />{state}</Badge>
    </div>
  );
}

export function Dashboard() {
  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: investigationApi.health,
    refetchInterval: 30000,
  });
  const graphHealthQuery = useQuery({
    queryKey: ['graph-health'],
    queryFn: graphApi.health,
    refetchInterval: 30000,
  });
  const investigationsQuery = useQuery({
    queryKey: ['investigations'],
    queryFn: () => investigationApi.listInvestigations(20),
  });
  const metricsQuery = useQuery({
    queryKey: ['investigation-metrics'],
    queryFn: investigationApi.getMetrics,
    refetchInterval: 30000,
  });

  const runs = investigationsQuery.data?.data?.investigations || [];
  const metrics = metricsQuery.data?.data;
  const pipelineLatency = metrics?.latency_benchmarks?.end_to_end_pipeline;
  const verdicts = metrics?.verdict_distribution || {};
  const recentRelatedCount = runs.reduce((sum, item) => sum + (Number(item.related_count) || 0), 0);
  const graphConnected = graphHealthQuery.data?.data?.neo4j === 'connected';
  const apiReady = Boolean(healthQuery.data) && !healthQuery.isError;

  return (
    <div className="p-5 sm:p-8 lg:p-10">
      <div className="mx-auto max-w-6xl space-y-7">
        <header className="flex flex-col gap-5 border-b border-neutral-200 pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary-700">CYRAXI · Investigation workspace</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-950">Threat investigations</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-neutral-600">Review archive-backed evidence, graph relationships, and observed pipeline performance.</p>
          </div>
          <Link to="/investigate" className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-primary-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-primary-900">
            <Play className="h-4 w-4" /> New investigation
          </Link>
        </header>

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Current workspace metrics">
          <Summary label="Saved investigations" value={metricsQuery.isLoading ? '…' : metrics?.total_investigations ?? '—'} note="Persisted reports in this workspace" icon={Database} />
          <Summary label="Phishing verdicts" value={metricsQuery.isLoading ? '…' : verdicts.phishing ?? '—'} note={`${verdicts.suspicious ?? 0} suspicious · ${verdicts.benign ?? 0} benign`} icon={ShieldAlert} />
          <Summary label="Related links" value={metricsQuery.isLoading ? '…' : metrics?.graph_metrics?.total_related_matches ?? recentRelatedCount} note="Matches across saved reports" icon={GitBranch} />
          <Summary label="Mean run time" value={pipelineLatency?.count ? formatDuration(pipelineLatency.mean_ms) : '—'} note={pipelineLatency?.count ? `${pipelineLatency.count} measured runs · P95 ${Math.round(pipelineLatency.p95_ms)} ms` : 'No measured runs yet'} icon={Clock3} />
        </section>

        <section className="grid gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(260px,0.8fr)]">
          <div className="border-y border-neutral-200 bg-white">
            <div className="flex items-center justify-between gap-3 border-b border-neutral-100 px-5 py-4">
              <div><h2 className="text-sm font-semibold text-neutral-900">Recent investigations</h2><p className="mt-1 text-xs text-neutral-500">Latest reports saved from actual archive observations.</p></div>
              <Link to="/history" className="inline-flex items-center gap-1 text-xs font-semibold text-primary-700 hover:text-primary-900">All reports <ArrowRight className="h-3.5 w-3.5" /></Link>
            </div>
            {investigationsQuery.isLoading ? (
              <p className="p-5 text-sm text-neutral-500">Loading saved reports…</p>
            ) : investigationsQuery.isError ? (
              <p className="p-5 text-sm text-rose-700">Saved reports are unavailable: {investigationsQuery.error.message}</p>
            ) : runs.length === 0 ? (
              <div className="p-8 text-center"><p className="text-sm font-medium text-neutral-800">No saved investigations</p><p className="mt-1 text-xs text-neutral-500">Choose observations from the indexed archive to begin.</p><Link to="/investigate" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-primary-700">Select observations <ArrowRight className="h-3.5 w-3.5" /></Link></div>
            ) : (
              <div className="divide-y divide-neutral-100">
                {runs.slice(0, 8).map((run) => (
                  <Link key={run.investigation_id} to={`/report/${run.investigation_id}`} className="grid gap-2 px-5 py-3.5 hover:bg-neutral-50 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
                    <div className="min-w-0"><p className="truncate text-sm font-medium text-neutral-800">{run.input_type === 'url' ? defangUrl(run.input_value) : truncateId(run.observation_id, 36)}</p><p className="mt-0.5 text-[11px] text-neutral-500">{formatDate(run.created_at)} · {truncateId(run.observation_id, 24)}</p></div>
                    <div className="flex items-center gap-3 text-xs text-neutral-600"><span className="inline-flex items-center gap-1"><GitBranch className="h-3.5 w-3.5" />{run.related_count ?? 0}</span><span>{formatDuration(run.runtime_ms)}</span></div>
                    <Badge variant={run.status === 'success' ? 'success' : 'warning'}>{run.status}</Badge>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <aside className="border-y border-neutral-200 bg-white px-5 py-4">
            <div className="mb-1 flex items-center gap-2"><Activity className="h-4 w-4 text-primary-700" /><h2 className="text-sm font-semibold text-neutral-900">Service status</h2></div>
            <ServiceStatus label="Investigation API" loading={healthQuery.isLoading} error={healthQuery.isError} ready={apiReady} readyText="Responding" detail="Analysis and report endpoints" />
            <ServiceStatus label="Neo4j graph" loading={graphHealthQuery.isLoading} error={graphHealthQuery.isError} ready={graphConnected} detail={graphHealthQuery.data?.data?.neo4j_uri || 'Graph database'} />
            {metricsQuery.isError && <p className="mt-3 text-xs text-rose-700">Workspace metrics unavailable: {metricsQuery.error.message}</p>}
            <Link to="/metrics" className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-primary-700 hover:text-primary-900">Operational performance <ArrowRight className="h-3.5 w-3.5" /></Link>
          </aside>
        </section>
      </div>
    </div>
  );
}
