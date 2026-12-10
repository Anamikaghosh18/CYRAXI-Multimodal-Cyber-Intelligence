import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, GitBranch, Link2, Search, ShieldCheck } from 'lucide-react';
import { investigationApi } from '../lib/api.js';
import { recordedEvaluation } from '../data/showcase.js';
import { ColumnChart, HorizontalBarChart } from '../components/EvaluationCharts.jsx';

const DETECTION_ROWS = [
  { key: 'url', name: 'URL risk baseline', role: 'Rule-based address checks', description: 'Looks for suspicious URL patterns.' },
  { key: 'html_nlp', name: 'Page structure baseline', role: 'HTML and language signals', description: 'Looks for login forms and page clues.' },
  { key: 'multimodal_fusion', name: 'Combined baseline', role: 'URL + page evidence', description: 'Combines available baseline scores.' },
  { key: 'ocr', name: 'Screenshot text', role: 'Evidence extractor', description: 'Reads text; it does not produce a phishing classifier score.' },
];

export function PerformanceMetrics() {
  const { data, error } = useQuery({ queryKey: ['model-evaluation-metrics'], queryFn: investigationApi.getModelMetrics, refetchInterval: 60000 });
  const modelData = data?.data || {};
  const detection = modelData.multimodal_detection || {};
  const modalities = detection.modalities || {};
  const metadata = detection.evaluation_metadata || {};
  const classes = metadata.archive_class_counts || { phishing: recordedEvaluation.detection.phishing, benign: recordedEvaluation.detection.benign };
  const campaign = modelData.campaign_link || {};
  const campaignMetrics = campaign.test_metrics || recordedEvaluation.campaign;
  const campaignPairs = campaign.pair_counts?.test?.total || recordedEvaluation.campaign.testPairs;
  const evaluatedCount = metadata.labeled_observations_in_archive_slice ?? recordedEvaluation.detection.observations;
  const recallChart = DETECTION_ROWS.filter((row) => row.key !== 'ocr').map((row) => ({
    label: row.name,
    shortLabel: row.key === 'multimodal_fusion' ? 'Combined' : row.key === 'html_nlp' ? 'Page' : 'URL',
    value: modalities[row.key]?.reported_decision_metrics?.phishing_recall ?? (row.key === 'url' ? recordedEvaluation.detection.urlRecall : row.key === 'html_nlp' ? recordedEvaluation.detection.htmlRecall : recordedEvaluation.detection.fusionRecall),
  }));
  const coverageChart = DETECTION_ROWS.map((row) => {
    const result = modalities[row.key] || {};
    const statusCounts = result.status_counts || {};
    const count = row.key === 'ocr'
      ? Object.values(statusCounts).reduce((sum, value) => sum + (Number(value) || 0), 0)
      : result.decision_samples ?? Object.values(statusCounts).reduce((sum, value) => sum + (Number(value) || 0), 0);
    return { label: row.name, value: evaluatedCount ? Math.min(1, count / evaluatedCount) : null };
  });

  return <div className="px-4 py-6 sm:px-8 sm:py-8"><div className="mx-auto max-w-6xl space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wider text-[#167663]">CYRAXI · Results</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">Model overview</h1><p className="mt-1 text-sm text-slate-600">Phishing checks and campaign linking, in one view.</p></div><Link to="/evaluation" className="inline-flex items-center gap-2 rounded-xl bg-[#145b4d] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#10493e]">Run evaluation <ArrowRight className="h-4 w-4" /></Link></header>

    <section className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600"><span className="inline-flex items-center gap-2"><Search className="h-4 w-4 text-[#167663]"/>Check page clues</span><ArrowRight className="hidden h-4 w-4 text-slate-300 sm:block"/><span className="inline-flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-[#167663]"/>Estimate phishing risk</span><ArrowRight className="hidden h-4 w-4 text-slate-300 sm:block"/><span className="inline-flex items-center gap-2"><Link2 className="h-4 w-4 text-[#167663]"/>Connect related pages</span><Link to="/demo" className="ml-auto text-sm font-semibold text-[#126452]">View example <ArrowRight className="ml-1 inline h-3.5 w-3.5"/></Link></section>

    {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">Could not load the latest saved results: {error.message}</div>}

    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><div className="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 className="text-base font-semibold text-slate-950">Phishing checks</h2><p className="mt-1 text-xs text-slate-500">{evaluatedCount} saved pages · {classes.phishing ?? 0} marked phishing · {classes.benign ?? 0} marked safe</p></div><span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800">No safe pages in this sample</span></div>
      <div className="grid gap-4 lg:grid-cols-2"><ColumnChart title="Pages flagged as phishing" description="Higher bars mean more known phishing pages were caught. This sample cannot show false alarms." data={recallChart}/><HorizontalBarChart title="Checks that returned a result" description={`Usable outputs out of ${evaluatedCount} pages. Screenshot text is evidence only, not a verdict.`} data={coverageChart}/></div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{DETECTION_ROWS.map((row)=><div key={row.key} className="rounded-lg bg-slate-50 px-3 py-2.5"><p className="text-xs font-semibold text-slate-800">{row.name}</p><p className="mt-0.5 text-xs leading-4 text-slate-500">{row.description}</p></div>)}</div>
    </section>

    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><div className="mb-2 flex flex-wrap items-end justify-between gap-2"><div><div className="flex items-center gap-2"><GitBranch className="h-4 w-4 text-violet-700"/><h2 className="text-base font-semibold text-slate-950">Campaign linking model</h2></div><p className="mt-1 text-xs text-slate-500">Ranks pairs of pages that may belong to the same campaign · {campaignPairs.toLocaleString()} held-out test pairs</p></div><Link to="/graph-evaluation" className="text-sm font-semibold text-[#126452]">Graph results <ArrowRight className="ml-1 inline h-3.5 w-3.5"/></Link></div><ColumnChart title="Test results" description="All five comparison metrics. Higher is better; these measure page linking, not phishing detection." data={[
        { label: 'Average precision', shortLabel: 'Avg. precision', value: campaignMetrics.average_precision },
        { label: 'ROC-AUC', shortLabel: 'ROC-AUC', value: campaignMetrics.roc_auc },
        { label: 'Precision', shortLabel: 'Precision', value: campaignMetrics.precision },
        { label: 'Recall', shortLabel: 'Recall', value: campaignMetrics.recall },
        { label: 'F1 score', shortLabel: 'F1', value: campaignMetrics.f1 },
      ]}/></section>

    <p className="text-xs leading-5 text-slate-500">{error ? 'Recorded results are shown while live evaluation data is unavailable.' : 'These are saved project results. Run an evaluation to create a fresh comparison.'} A balanced phishing and safe sample is needed to measure false alarms and overall accuracy.</p>
  </div></div>;
}
