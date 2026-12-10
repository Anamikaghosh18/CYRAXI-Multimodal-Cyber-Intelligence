import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowRight, Loader2, Play, RefreshCw, Sparkles, GitBranch, SlidersHorizontal, Waypoints } from 'lucide-react';
import { investigationApi } from '../lib/api.js';
import { ColumnChart, HorizontalBarChart } from '../components/EvaluationCharts.jsx';

const EVALUATION_MODELS = [
  ['url', 'URL risk baseline'],
  ['html_nlp', 'Page structure baseline'],
  ['ocr', 'Screenshot text extraction'],
  ['multimodal_fusion', 'Combined baseline'],
];

function errorText(error) {
  return error?.response?.data?.detail || error?.message || 'The evaluation could not start.';
}

export function RunEvaluation() {
  const [sampleSize, setSampleSize] = useState(100);
  const [runId, setRunId] = useState(null);
  const [graphRunId, setGraphRunId] = useState(null);
  const queryClient = useQueryClient();
  const startMutation = useMutation({ mutationFn: investigationApi.startEvaluationRun, onSuccess: (response) => setRunId(response.data.run_id) });
  const startGraphMutation = useMutation({ mutationFn: investigationApi.startEvaluationRun, onSuccess: (response) => setGraphRunId(response.data.run_id) });
  const runQuery = useQuery({
    queryKey: ['evaluation-run', runId],
    queryFn: () => investigationApi.getEvaluationRun(runId),
    enabled: Boolean(runId),
    refetchInterval: (query) => ['queued', 'running'].includes(query.state.data?.data?.status) ? 2000 : false,
  });
  const graphRunQuery = useQuery({
    queryKey: ['evaluation-run', graphRunId],
    queryFn: () => investigationApi.getEvaluationRun(graphRunId),
    enabled: Boolean(graphRunId),
    refetchInterval: (query) => ['queued', 'running'].includes(query.state.data?.data?.status) ? 2000 : false,
  });
  const job = runQuery.data?.data;
  const graphJob = graphRunQuery.data?.data;
  const resultQuery = useQuery({ queryKey: ['model-evaluation-metrics'], queryFn: investigationApi.getModelMetrics, enabled: job?.status === 'completed', staleTime: 0 });

  useEffect(() => {
    if (job?.status === 'completed') {
      queryClient.invalidateQueries({ queryKey: ['model-evaluation-metrics'] });
      if (!graphRunId && !startGraphMutation.isPending) {
        startGraphMutation.mutate({ kind: 'graph_ai', sample_size: sampleSize });
      }
    }
  }, [job?.status, graphRunId, queryClient, sampleSize, startGraphMutation.isPending]);

  useEffect(() => {
    if (graphJob?.status === 'completed') {
      queryClient.invalidateQueries({ queryKey: ['model-evaluation-metrics'] });
    }
  }, [graphJob?.status, queryClient]);

  const report = resultQuery.data?.data?.multimodal_detection;
  const metadata = report?.evaluation_metadata || {};
  const modalities = report?.modalities || {};
  const evaluatedCount = metadata.labeled_observations_in_archive_slice || 0;
  const running = ['queued', 'running'].includes(job?.status);
  const start = () => {
    setRunId(null);
    setGraphRunId(null);
    startMutation.mutate({ kind: 'multimodal', sample_size: sampleSize });
  };
  const recallChart = EVALUATION_MODELS.filter(([key]) => key !== 'ocr').map(([key, label]) => ({
    label,
    shortLabel: key === 'multimodal_fusion' ? 'Combined' : key === 'html_nlp' ? 'Page' : 'URL',
    value: modalities[key]?.reported_decision_metrics?.phishing_recall ?? null,
  }));
  const coverageChart = EVALUATION_MODELS.map(([key, label]) => {
    const item = modalities[key] || {};
    const outputCount = key === 'ocr'
      ? Object.values(item.status_counts || {}).reduce((sum, count) => sum + Number(count || 0), 0)
      : item.decision_samples ?? 0;
    return { label, value: evaluatedCount ? Math.min(1, outputCount / evaluatedCount) : null };
  });
  const graphDiscovery = resultQuery.data?.data?.graph_discovery || {};
  const graphCommunity = graphDiscovery.community_metrics || {};
  const graphCampaign = graphDiscovery.campaign_discovery_metrics || {};
  const topLinkages = graphDiscovery.top_linkages || [];

  return <div className="px-4 py-5 sm:px-8 sm:py-7"><div className="mx-auto max-w-5xl space-y-5">
    <header className="fade-in flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-indigo-600">CYRAXI · Evaluation demo</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">Run the multimodal demo</h1><p className="mt-1 text-sm text-slate-600">Compare phishing checks against the labels in the saved archive.</p></div><div className="flex gap-2"><Link to="/graph-evaluation" className="secondary-button hidden px-3 py-2.5 text-sm sm:inline-flex"><GitBranch className="h-4 w-4"/>Graph AI</Link><Link to="/model-metrics" className="secondary-button hidden px-3 py-2.5 text-sm sm:inline-flex"><SlidersHorizontal className="h-4 w-4"/>Trained model</Link></div></header>

    <section className="grid gap-4">
      <article className="surface-card fade-in stagger-1 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-end gap-3"><label className="min-w-48 flex-1 text-xs font-medium text-slate-600">Maximum records to evaluate
          <select value={sampleSize} onChange={(event) => setSampleSize(Number(event.target.value))} disabled={running || startMutation.isPending} className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100">{[100, 250, 500, 1000, 2500, 5000].map((size) => <option key={size} value={size}>{size.toLocaleString()} pages</option>)}</select>
        </label>
        <button type="button" onClick={start} disabled={running || startMutation.isPending} className="primary-button min-h-11 px-5 py-2.5 text-sm">{running || startMutation.isPending ? <><Loader2 className="h-4 w-4 animate-spin" />Running evaluation…</> : <><Play className="h-4 w-4" />Run evaluation</>}</button></div>
        <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500"><Sparkles className="h-3.5 w-3.5 text-[#167663]"/>Runs saved data through URL, page, screenshot-text, and combined checks. It does not train or change a model.</p>
        {startMutation.isError && <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{errorText(startMutation.error)}</p>}
        {runQuery.isError && <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">Could not read run status: {errorText(runQuery.error)}</p>}
      </article>
    </section>

    {job && <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3"><div className="flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${job.status==='completed'?'bg-emerald-500':job.status==='failed'?'bg-rose-500':'animate-pulse bg-amber-500'}`}/><span className="text-sm font-semibold capitalize text-slate-900">{job.status}</span><span className="text-xs text-slate-500">· {job.sample_size} pages · <code>{job.run_id}</code></span></div>{running&&<span className="inline-flex items-center gap-2 text-xs text-slate-500"><Loader2 className="h-3.5 w-3.5 animate-spin text-[#167663]"/>Calculating results</span>}{job.status==='failed'&&<p className="w-full whitespace-pre-wrap border-t border-rose-100 pt-2 text-sm text-rose-800">{job.error}</p>}</section>}

    {job?.status === 'completed' && report && <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wider text-[#167663]">Run complete</p><h2 className="mt-1 text-xl font-semibold text-slate-950">Evaluation results</h2><p className="mt-1 text-sm text-slate-600">{metadata.labeled_observations_in_archive_slice} labeled pages · {metadata.archive_class_counts?.phishing ?? 0} phishing · {metadata.archive_class_counts?.benign ?? 0} safe</p></div><Link to="/model-metrics" className="inline-flex items-center gap-1 text-sm font-semibold text-[#126452]">View trained model metrics <ArrowRight className="h-4 w-4" /></Link></div>
      <div className="grid gap-3 sm:grid-cols-3">{[
        ['Pages evaluated', evaluatedCount],
        ['Phishing pages found', modalities.multimodal_fusion?.reported_decision_metrics?.true_positives ?? '—'],
        ['Phishing pages missed', modalities.multimodal_fusion?.reported_decision_metrics?.false_negatives ?? '—'],
      ].map(([label,value])=><article key={label} className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums text-slate-950">{value}</p></article>)}</div>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 px-4 py-3"><h3 className="text-sm font-semibold text-slate-900">Results by check</h3><p className="mt-0.5 text-xs text-slate-500">OCR reads screenshot text; it does not make a phishing decision.</p></div><div className="divide-y divide-slate-100">{EVALUATION_MODELS.map(([key,title])=>{const item=modalities[key]||{};const decision=item.reported_decision_metrics||{};const statusCounts=item.status_counts||{};const outputs=key==='ocr'?Object.values(statusCounts).reduce((sum,count)=>sum+(Number(count)||0),0):item.decision_samples??0;const recall=decision.phishing_recall;const flagged=Number(decision.true_positives||0)+Number(decision.false_positives||0);return <article key={key} className="grid gap-2 px-4 py-3 sm:grid-cols-[1.5fr_.7fr_.7fr_.7fr] sm:items-center"><div><p className="text-sm font-semibold text-slate-900">{title}</p><p className="mt-0.5 text-xs text-slate-500">{outputs} usable outputs</p></div><div><p className="text-[10px] uppercase tracking-wide text-slate-400">Caught</p><p className="text-sm font-semibold tabular-nums text-slate-900">{typeof recall==='number'?`${(recall*100).toFixed(1)}%`:'Evidence only'}</p></div><div><p className="text-[10px] uppercase tracking-wide text-slate-400">Flagged</p><p className="text-sm font-semibold tabular-nums text-slate-900">{key==='ocr'?'—':flagged}</p></div><div><p className="text-[10px] uppercase tracking-wide text-slate-400">Missed</p><p className="text-sm font-semibold tabular-nums text-slate-900">{key==='ocr'?'—':decision.false_negatives??'—'}</p></div></article>;})}</div></div>
      <div className="grid gap-4 lg:grid-cols-2"><ColumnChart title="Phishing pages caught" description="Recall: share of known phishing pages flagged by each check." data={recallChart}/><HorizontalBarChart title="Result coverage" description={`Checks that returned a usable result out of ${evaluatedCount} labeled pages.`} data={coverageChart}/></div>
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-950">{metadata.archive_class_counts?.benign ? 'This sample contains phishing and safe pages; review saved metrics for false alarm and overall performance measures.' : 'No safe pages were present in this sample, so false alarms, precision, specificity, and overall accuracy cannot be measured.'} The saved output includes the full machine-readable metrics.</div>
    </section>}

    {job?.status === 'completed' && resultQuery.isError && <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">Run completed, but the saved metrics could not be loaded. <button type="button" onClick={() => resultQuery.refetch()} className="ml-1 inline-flex items-center gap-1 font-semibold underline"><RefreshCw className="h-3.5 w-3.5" />Retry</button></div>}

    <article className="surface-card rounded-2xl p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700"><Waypoints className="h-4 w-4" /></span><div><p className="text-xs font-bold uppercase tracking-[.14em] text-indigo-600">Knowledge graph linkages</p><h3 className="mt-1 text-sm font-semibold text-slate-950">Campaign relationships discovered from this evaluation</h3></div></div>
        <Link to="/graph-evaluation" className="secondary-button px-3 py-2 text-xs">Open Graph AI <ArrowRight className="h-3.5 w-3.5" /></Link>
      </div>
      {graphJob?.status === 'running' || graphJob?.status === 'queued' ? <div className="mt-4 flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-3 text-xs text-slate-600"><Loader2 className="h-4 w-4 animate-spin text-indigo-600" />Building entity candidates and campaign linkages…</div> : graphJob?.status === 'failed' ? <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{graphJob.error || 'Knowledge graph linkage discovery failed.'}</p> : <>
        <div className="mt-4 grid gap-2 sm:grid-cols-3"><div className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] uppercase tracking-wide text-slate-400">Candidate pairs</p><p className="mt-1 text-xl font-semibold text-slate-950">{Number(graphDiscovery.total_candidates || 0).toLocaleString()}</p></div><div className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] uppercase tracking-wide text-slate-400">Strong linkages</p><p className="mt-1 text-xl font-semibold text-slate-950">{Number(graphDiscovery.high_similarity_count || 0).toLocaleString()}</p></div><div className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] uppercase tracking-wide text-slate-400">Communities found</p><p className="mt-1 text-xl font-semibold text-slate-950">{Number(graphCommunity.community_count || 0).toLocaleString()}</p></div></div>
        {topLinkages.length > 0 ? <div className="mt-4"><h4 className="text-xs font-semibold text-slate-800">Strongest discovered links</h4><div className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">{topLinkages.slice(0, 8).map((link, index) => <div key={`${link.observation_id_1}-${link.observation_id_2}-${index}`} className="flex items-center gap-3 px-3 py-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[10px] font-bold text-indigo-700">{index + 1}</span><div className="min-w-0 flex-1"><p className="truncate font-mono text-[11px] text-slate-800">{link.observation_id_1} ↔ {link.observation_id_2}</p><p className="mt-0.5 text-[10px] text-slate-500">{link.explanation || link.category}</p></div><strong className="text-sm tabular-nums text-slate-950">{Number(link.similarity_score).toFixed(3)}</strong></div>)}</div></div> : <p className="mt-4 text-xs text-slate-500">No ranked linkage pairs passed the similarity threshold.</p>}
      </>}
    </article>

    <p className="text-xs leading-5 text-slate-500">For individual evidence, <Link to="/investigate" className="font-semibold text-[#126452]">investigate an archive record</Link>. For campaign clusters, open <Link to="/graph-evaluation" className="font-semibold text-[#126452]">Graph AI</Link>.</p>
  </div></div>;
}
