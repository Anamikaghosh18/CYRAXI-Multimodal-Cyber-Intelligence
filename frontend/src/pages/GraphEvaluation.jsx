import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, GitBranch, Loader2, Play, Waypoints, Share2, Search, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { investigationApi } from '../lib/api.js';
import { recordedEvaluation } from '../data/showcase.js';
import { ColumnChart, HorizontalBarChart, PipelineChart } from '../components/EvaluationCharts.jsx';
import { GraphExplorer } from '../components/GraphExplorer.jsx';

function ValueCard({ label, value, help }) {
  return <article className="surface-card surface-card-hover rounded-2xl p-4"><p className="text-sm font-medium text-slate-600">{label}</p><p className="mt-2 text-2xl font-semibold tabular-nums text-slate-950">{value}</p>{help && <p className="mt-1 text-xs leading-5 text-slate-500">{help}</p>}</article>;
}

function errorText(error) {
  return error?.response?.data?.detail || error?.message || 'The graph evaluation could not start.';
}

export function GraphEvaluation() {
  const [sampleSize, setSampleSize] = useState(100);
  const [runId, setRunId] = useState(null);
  const queryClient = useQueryClient();
  const startMutation = useMutation({ mutationFn: investigationApi.startEvaluationRun, onSuccess: (response) => setRunId(response.data.run_id) });
  const runQuery = useQuery({ queryKey: ['evaluation-run', runId], queryFn: () => investigationApi.getEvaluationRun(runId), enabled: Boolean(runId), refetchInterval: (query) => ['queued', 'running'].includes(query.state.data?.data?.status) ? 2000 : false });
  const metricsQuery = useQuery({ queryKey: ['model-evaluation-metrics'], queryFn: investigationApi.getModelMetrics, staleTime: 0 });
  const job = runQuery.data?.data;
  const summary = metricsQuery.data?.data?.graph_discovery || {};
  const campaign = summary.campaign_discovery_metrics || {};
  const pair = campaign.pair_ranking || {};
  const clustering = campaign.clustering || {};
  const bCubed = clustering.b_cubed || {};
  const community = summary.community_metrics || recordedEvaluation.graph;
  const running = ['queued', 'running'].includes(job?.status);

  useEffect(() => {
    if (job?.status === 'completed') queryClient.invalidateQueries({ queryKey: ['model-evaluation-metrics'] });
  }, [job?.status, queryClient]);

  function start() {
    setRunId(null);
    startMutation.mutate({ kind: 'graph_ai', sample_size: sampleSize });
  }

  const scores = [
    ['Candidate recall', campaign.candidate_recall ?? recordedEvaluation.graph.candidateRecall, 'How many labeled related pairs were generated as candidates.'],
    ['Pair average precision', pair.average_precision ?? recordedEvaluation.graph.averagePrecision, 'Ranking quality over scored candidate pairs.'],
    ['Pair F1', pair.f1 ?? recordedEvaluation.graph.pairF1, 'Precision and recall at the selected similarity threshold.'],
    ['B-cubed F1', bCubed.f1 ?? recordedEvaluation.graph.bCubedF1, 'Cluster quality measured at the record level.'],
    ['Modularity', community.modularity, 'How densely connected each detected community is.'],
    ['Adjusted Rand index', community.adjusted_rand_index ?? community.ari, 'Agreement between predicted clusters and source family labels.'],
    ['Normalized mutual information', community.normalized_mutual_info ?? community.nmi, 'Shared information between clusters and source labels.'],
    ['Precision at 10', pair.precision_at_10 ?? null, 'Relevant links among the top ten ranked pairs.'],
  ];
  const displayMetric = (value) => typeof value === 'number' ? value.toFixed(3) : '—';
  const rankingChart = [
    { label: 'Candidate recall', value: campaign.candidate_recall ?? recordedEvaluation.graph.candidateRecall },
    { label: 'Pair average precision', value: pair.average_precision ?? recordedEvaluation.graph.averagePrecision },
    { label: 'Pair precision', value: pair.precision ?? null },
    { label: 'Pair recall', value: pair.recall ?? null },
    { label: 'Precision at 10', value: pair.precision_at_10 ?? null },
  ];
  const communityChart = [
    { label: 'B-cubed F1', shortLabel: 'B-cubed', value: bCubed.f1 ?? recordedEvaluation.graph.bCubedF1 },
    { label: 'Modularity', shortLabel: 'Modularity', value: community.modularity },
    { label: 'Adjusted Rand index', shortLabel: 'ARI', value: community.adjusted_rand_index ?? community.ari },
    { label: 'Normalized MI', shortLabel: 'NMI', value: community.normalized_mutual_info ?? community.nmi },
  ];
  const pipelineChart = [
    { label: 'Candidate pairs generated', value: summary.total_candidates ?? campaign.total_candidates ?? 0 },
    { label: 'Pairs scored', value: pair.eligible_scored_pairs ?? 0 },
    { label: `Pairs above ${summary.min_score ?? 0.3} similarity`, value: summary.total_similarities ?? 0 },
    { label: 'High similarity pairs', value: summary.high_similarity_count ?? 0 },
  ];

  return <div className="px-4 py-6 sm:px-8 sm:py-9"><div className="mx-auto max-w-6xl space-y-7">
    <header className="fade-in"><p className="text-xs font-bold uppercase tracking-[.16em] text-indigo-600">Campaign connections · Explore the graph</p><h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">Could these pages be part of the same campaign?</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">The graph checks clues shared between saved pages, ranks likely connections, and groups connected pages. This is separate from deciding whether one page is phishing.</p></header>
    <section className="grid gap-3 sm:grid-cols-3">{[[Search,'Find possible matches','First, gather pairs of pages that share useful clues.'],[Share2,'Score each connection','Then estimate which pairs look more alike.'],[Users,'Group connected pages','Finally, form communities that may point to a campaign.']].map(([Icon,title,copy],index)=><article key={title} className="surface-card surface-card-hover relative flex gap-3 rounded-2xl p-4"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700"><Icon className="h-5 w-5"/></span><div><p className="text-xs font-bold uppercase tracking-wide text-indigo-600">Part {index+1}</p><h2 className="mt-0.5 text-sm font-semibold text-slate-900">{title}</h2><p className="mt-1 text-xs leading-5 text-slate-600">{copy}</p></div>{index<2&&<ArrowRight className="absolute -right-3 top-7 z-10 hidden h-5 w-5 rounded-full bg-white text-slate-400 sm:block"/>}</article>)}</section>

    <section className="grid gap-5 lg:grid-cols-[1fr_.8fr]">
      <article className="surface-card fade-in stagger-1 rounded-2xl p-5 sm:p-7"><div className="flex items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-700"><GitBranch className="h-5 w-5" /></span><div><h2 className="text-lg font-semibold text-slate-950">Try campaign discovery</h2><p className="mt-1 text-sm leading-5 text-slate-600">Pick a saved-page sample to see how many likely links and groups the system finds. This preview does not change the live graph database.</p></div></div><div className="mt-5 flex flex-wrap items-end gap-3"><label className="text-sm font-medium text-slate-800">Dataset sample<select value={sampleSize} disabled={running || startMutation.isPending} onChange={(event) => setSampleSize(Number(event.target.value))} className="mt-2 block rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm">{[100, 250, 500, 1000, 2500, 5000].map((size) => <option key={size} value={size}>{size.toLocaleString()} records</option>)}</select></label><button type="button" onClick={start} disabled={running || startMutation.isPending} className="primary-button px-5 py-3 text-sm">{running || startMutation.isPending ? <><Loader2 className="h-4 w-4 animate-spin" />Running…</> : <><Play className="h-4 w-4" />Run Graph AI evaluation</>}</button></div>{startMutation.isError && <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{errorText(startMutation.error)}</p>}{runQuery.isError && <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">Could not read run status: {errorText(runQuery.error)}</p>}{job && <p className="mt-4 text-sm text-slate-600">Run <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{job.run_id}</code> · <span className="font-semibold capitalize">{job.status}</span>{job.error && <span className="mt-2 block whitespace-pre-wrap text-rose-700">{job.error}</span>}</p>}</article>
      <aside className="rounded-2xl border border-violet-100 bg-violet-50 p-5 sm:p-7"><div className="flex items-center gap-2 text-sm font-semibold text-violet-950"><Waypoints className="h-4 w-4" />Current saved result</div><div className="mt-4 grid grid-cols-2 gap-3"><div className="rounded-xl bg-white p-3"><p className="text-xs text-slate-500">Pages in sample</p><p className="mt-1 text-lg font-semibold text-slate-950">{summary.total_observations ?? community.observations ?? community.assigned_observations ?? '—'} records</p></div><div className="rounded-xl bg-white p-3"><p className="text-xs text-slate-500">Groups found</p><p className="mt-1 text-lg font-semibold text-slate-950">{community.community_count ?? '—'}</p></div></div><p className="mt-4 text-xs leading-5 text-violet-900">Known campaign labels are used only after grouping to check how good the groups were. They are not used to create the links.</p></aside>
    </section>

    {job?.status === 'running' && <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600"><Loader2 className="h-4 w-4 animate-spin text-[#167663]" />Building candidates and calculating graph metrics for {job.sample_size} records.</div>}

    {metricsQuery.isLoading ? <p className="text-sm text-slate-500">Loading saved graph metrics…</p> : metricsQuery.isError ? <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">Graph metrics could not be loaded: {errorText(metricsQuery.error)}</p> : <section><div className="mb-4"><h2 className="text-lg font-semibold text-slate-950">How good are the connections and groups?</h2><p className="mt-1 text-sm text-slate-600">{summary.total_observations || community.observations || community.assigned_observations || 'Exploratory'} record sample · {community.algorithm || 'Louvain community detection'}</p></div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{scores.map(([label, value, help]) => <ValueCard key={label} label={label} value={displayMetric(value)} help={help} />)}</div><div className="mt-5 grid gap-5 lg:grid-cols-2"><HorizontalBarChart title="Did it find likely page connections?" description="Scores range from 0 to 1. Higher generally means more known links were found or ranked well." data={rankingChart} /><ColumnChart title="Did it group pages in a useful way?" description="Modularity checks graph shape; ARI, NMI, and B-cubed compare groups against known campaign labels." data={communityChart} /></div><div className="mt-5 grid gap-5 lg:grid-cols-2"><PipelineChart title="From possible pairs to strong links" description="Each step narrows the set. The bars show counts, not percentages." data={pipelineChart} /><div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-950"><h3 className="font-semibold">A simple guide to the scores</h3><p className="mt-2">Candidate recall asks whether known related pairs made the shortlist. Pair precision asks how many selected links were correct. B-cubed, ARI, and NMI compare groups with known campaign families. Modularity checks whether links sit within groups.</p><p className="mt-3 font-medium">These results come from a limited archive experiment; they are not a promise of production performance.</p></div></div></section>}
    <GraphExplorer />

    <Link to="/model-metrics" className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#126452]">View trained model metrics <ArrowRight className="h-4 w-4" /></Link>
  </div></div>;
}
