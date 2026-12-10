import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, AlertTriangle, ArrowRight, Waypoints } from 'lucide-react';
import { Link } from 'react-router-dom';
import { investigationApi } from '../lib/api.js';
import { recordedEvaluation } from '../data/showcase.js';
import urlEvaluation from '../data/urlEvaluationReport.json';
import { ColumnChart } from '../components/EvaluationCharts.jsx';

const URL_MODELS = [
  { key: 'majority_baseline', name: 'Majority baseline', shortName: 'Majority', color: '#8b96a5' },
  { key: 'heuristic_baseline', name: 'Rules baseline', shortName: 'Rules', color: '#a36a34' },
  { key: 'logistic_regression', name: 'Logistic regression', shortName: 'Logistic', color: '#5176b8' },
  { key: 'logistic_calibrated', name: 'Calibrated logistic', shortName: 'Logistic cal.', color: '#2679a8' },
  { key: 'random_forest', name: 'Random forest', shortName: 'Forest', color: '#18856d' },
  { key: 'hist_gradient_boosting', name: 'Hist. gradient boost', shortName: 'HGB', color: '#8a63bb' },
  { key: 'hgb_calibrated', name: 'Calibrated HGB', shortName: 'HGB cal.', color: '#bd7a23' },
  { key: 'soft_voting_ensemble', name: 'Soft voting ensemble', shortName: 'Ensemble', color: '#d15a6a' },
];
const CV_METRICS = [
  ['f1_mean', 'F1 score'],
  ['roc_auc_mean', 'ROC-AUC'],
  ['avg_precision_mean', 'PR-AUC'],
  ['precision_mean', 'Precision'],
  ['recall_mean', 'Recall'],
  ['accuracy_mean', 'Accuracy'],
];
const URL_FOLD_METRICS = urlEvaluation.models || {};

function pct(value) {
  return typeof value === 'number' && Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : '—';
}

function Panel({ title, caption, children, className = '' }) {
  return <section className={`surface-card surface-card-hover fade-in min-w-0 rounded-2xl p-4 sm:p-5 ${className}`}>
    <div className="mb-4">
      <h2 className="text-base font-semibold tracking-tight text-slate-950">{title}</h2>
      {caption && <p className="mt-1 text-xs leading-5 text-slate-500">{caption}</p>}
    </div>
    {children}
  </section>;
}

function FoldLineChart({ series, title, description }) {
  const width = 680, height = 245, left = 45, right = 18, top = 18, bottom = 36;
  const plotHeight = height - top - bottom, plotWidth = width - left - right;
  const y = (value) => top + plotHeight * (1 - Math.max(0, Math.min(1, value || 0)));
  const x = (index) => left + (plotWidth * index) / 4;
  const ticks = [0, .25, .5, .75, 1];
  return <figure><figcaption><h3 className="text-sm font-semibold text-slate-900">{title}</h3><p className="mt-1 text-xs text-slate-500">{description}</p></figcaption><div className="mt-3 overflow-x-auto"><svg viewBox={`0 0 ${width} ${height}`} className="h-auto min-w-[540px] w-full" role="img" aria-label={`${title}, five domain-held-out folds`}>
    {ticks.map((tick)=><g key={tick}><line x1={left} x2={width-right} y1={y(tick)} y2={y(tick)} stroke="#e8eeeb" strokeDasharray={tick===0?undefined:'3 5'}/><text x={left-8} y={y(tick)+4} textAnchor="end" fill="#82908a" fontSize="10">{Math.round(tick*100)}%</text></g>)}
    {[0,1,2,3,4].map((index)=><text key={index} x={x(index)} y={height-12} textAnchor="middle" fill="#64716b" fontSize="10">Fold {index+1}</text>)}
    {series.map((item)=><g key={item.name}><title>{item.name}</title><polyline fill="none" stroke={item.color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" points={item.values.map((value,index)=>`${x(index)},${y(value)}`).join(' ')}/>{item.values.map((value,index)=><g key={`${item.name}-${index}`}><circle cx={x(index)} cy={y(value)} r="4" fill="white" stroke={item.color} strokeWidth="2.5"><title>{`${item.name}, fold ${index+1}: ${pct(value)}`}</title></circle></g>)}</g>)}
  </svg></div><div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">{series.map((item)=><span key={item.name} className="inline-flex items-center gap-1.5 text-[11px] text-slate-600"><span className="h-2 w-2 rounded-full" style={{backgroundColor:item.color}}/>{item.name}</span>)}</div></figure>;
}

function ConfusionMatrix({ title, result, sampleCount, benignCount }) {
  const metrics = result?.reported_decision_metrics || {};
  const unavailable = benignCount === 0;
  const predictionCount = result?.decision_samples ?? sampleCount;
  const coverageLabel = predictionCount === sampleCount ? 'Full coverage' : `${predictionCount} outputs`;
  const cells = [
    { name: 'True positive', value: metrics.true_positives, color: 'bg-emerald-50 text-emerald-800' },
    { name: 'False negative', value: metrics.false_negatives, color: 'bg-rose-50 text-rose-800' },
    { name: 'False positive', value: unavailable ? null : metrics.false_positives, color: 'bg-amber-50 text-amber-800' },
    { name: 'True negative', value: unavailable ? null : metrics.true_negatives, color: 'bg-slate-50 text-slate-700' },
  ];
  return <article className="rounded-xl border border-slate-200 bg-white p-3"><div className="flex items-start justify-between gap-2"><div><h3 className="text-xs font-semibold text-slate-900">{title}</h3><p className="mt-0.5 text-[10px] text-slate-500">{coverageLabel}</p></div></div><div className="mt-3 grid grid-cols-2 gap-1.5">{cells.map((cell)=><div key={cell.name} className={`rounded-lg p-2 ${cell.color}`}><p className="text-[9px] font-medium opacity-80">{cell.name}</p><p className="mt-0.5 text-lg font-semibold tabular-nums">{cell.value == null ? 'N/M' : cell.value}</p></div>)}</div></article>;
}

function LinkageDiagram({ observations, candidates, strongLinks, communities }) {
  const nodes = [
    ['Pages', observations, 'bg-slate-100 text-slate-800'],
    ['Possible pairs', candidates, 'bg-sky-50 text-sky-800'],
    ['Strong links', strongLinks, 'bg-teal-50 text-teal-800'],
    ['Communities', communities, 'bg-violet-50 text-violet-800'],
  ];
  return <div className="overflow-x-auto"><div className="flex min-w-[640px] items-center justify-between gap-2 py-2">{nodes.map(([label,value,classes],index)=><div key={label} className="contents"><div className={`min-w-32 flex-1 rounded-xl border border-white px-3 py-3 text-center shadow-sm ${classes}`}><p className="text-[10px] font-medium opacity-70">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums">{Number(value||0).toLocaleString()}</p></div>{index<nodes.length-1&&<div className="flex w-12 shrink-0 flex-col items-center text-slate-400"><span className="text-[9px]">link</span><span className="text-lg leading-4">⟶</span></div>}</div>)}</div></div>;
}

export function CampaignModelMetrics() {
  const [selectedMetric, setSelectedMetric] = useState('f1_mean');
  const query = useQuery({ queryKey: ['model-evaluation-metrics'], queryFn: investigationApi.getModelMetrics, refetchInterval: 60000 });
  const payload = query.data?.data || {};
  const model = payload.campaign_link || {};
  const campaignTest = model.test_metrics || recordedEvaluation.campaign;
  const campaignPairs = model.pair_counts?.test?.total || recordedEvaluation.campaign.testPairs;
  const detection = payload.multimodal_detection || {};
  const detectionMeta = detection.evaluation_metadata || {};
  const modalities = detection.modalities || {};
  const classes = detectionMeta.archive_class_counts || {};
  const benignCount = Number(classes.benign || 0);
  const detectionCount = Number(detectionMeta.labeled_observations_in_archive_slice || 0);
  const graph = payload.graph_discovery || {};
  const community = graph.community_metrics || {};
  const graphPairs = graph.campaign_discovery_metrics?.pair_ranking || {};
  const urlSummary = urlEvaluation.summary_table || {};
  const urlMetricLabel = CV_METRICS.find(([key])=>key===selectedMetric)?.[1] || 'F1 score';
  const urlComparison = URL_MODELS.map((item)=>({label:item.name, shortLabel:item.shortName, value:urlSummary[item.key]?.[selectedMetric]}));
  const lineSeries = useMemo(()=>['logistic_regression','logistic_calibrated','random_forest','hist_gradient_boosting','hgb_calibrated','soft_voting_ensemble'].map((key)=>({
    name:URL_MODELS.find((modelItem)=>modelItem.key===key)?.name || key,
    color:URL_MODELS.find((modelItem)=>modelItem.key===key)?.color || '#167763',
    values:URL_FOLD_METRICS[key]?.f1s || [],
  })),[]);
  const campaignMetricChart = [
    ['Average precision', campaignTest.average_precision],
    ['ROC-AUC', campaignTest.roc_auc],
    ['Precision', campaignTest.precision],
    ['Recall', campaignTest.recall],
    ['F1 score', campaignTest.f1],
    ['Precision at 10', campaignTest.precision_at_10 ?? campaignTest.precisionAt10],
    ['Recall at 10', campaignTest.recall_at_10 ?? campaignTest.recallAt10],
    ['Candidate recall proxy', campaignTest.candidate_recall ?? campaignTest.candidateRecallProxy],
  ].map(([label,value])=>({label,shortLabel:label.replace('Average ','Avg. ').replace('Candidate recall proxy','Cand. proxy').replace('Precision at 10','P@10').replace('Recall at 10','R@10'),value}));
  const campaignFeatures = model.feature_names || [];
  const splitFamilies = model.campaign_families || {};
  const modelLinkData = {
    observations: graph.total_observations || community.observations || 100,
    candidates: graph.total_candidates || 0,
    strongLinks: graph.high_similarity_count || 0,
    communities: community.community_count || 0,
  };

  return <div className="overflow-x-hidden px-4 py-6 sm:px-8 sm:py-8"><div className="mx-auto max-w-7xl space-y-5">
    <header className="fade-in flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-indigo-600">Model performance · benchmark workspace</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">Models built and evaluated</h1><p className="mt-1 text-sm text-slate-600">URL classification, campaign linking, and the graph connections between them.</p></div><Link to="/" className="primary-button px-4 py-2.5 text-sm"><Activity className="h-4 w-4"/>Run a fresh evaluation</Link></header>

    {query.isError&&<div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">Live detection and campaign results could not be loaded: {query.error.message}. Saved URL cross-validation results are still shown.</div>}

    <section className="grid gap-5 xl:grid-cols-[1.45fr_.75fr]">
      <Panel title="URL model comparison" caption={`GroupKFold by domain · ${urlEvaluation.dataset_summary?.total_samples?.toLocaleString()} balanced URLs · ${urlEvaluation.dataset_summary?.num_features} lexical features · chart shows ${urlMetricLabel}`}>
        <div className="mb-3 flex flex-wrap gap-1.5">{CV_METRICS.map(([key,label])=><button key={key} type="button" onClick={()=>setSelectedMetric(key)} className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${selectedMetric===key?'bg-[#123f38] text-white shadow-sm':'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{label}</button>)}</div>
        <ColumnChart title={`${urlMetricLabel} by algorithm`} description="Fold means from cross-validation, not the locked final test score." data={urlComparison}/>
      </Panel>

      <Panel title="Fold-to-fold consistency" caption="Do the URL model scores stay similar across different domain groups?">
        <FoldLineChart title="F1 score across 5 folds" description="Each point is one validation fold; steadier lines indicate less variation between groups." series={lineSeries}/>
      </Panel>
    </section>

    <Panel title="Latest detection run · confusion matrices" caption={`${detectionCount || 'No'} labeled pages · ${classes.phishing ?? '—'} phishing · ${classes.benign ?? '—'} safe. N/M means the sample had no examples from that class, so those cells cannot be measured.`}>
      <div className="grid gap-3 md:grid-cols-2"><ConfusionMatrix title="URL analyzer" result={modalities.url} sampleCount={detectionCount} benignCount={benignCount}/><ConfusionMatrix title="Multimodal fusion" result={modalities.multimodal_fusion} sampleCount={detectionCount} benignCount={benignCount}/></div>
      <div className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2.5 text-[11px] leading-4 text-amber-900"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0"/><span>URL and fusion results are reported from the latest phishing-only archive run. This shows caught and missed phishing pages; false-positive and true-negative cells need safe examples.</span></div>
    </Panel>

    <section className="grid gap-5 xl:grid-cols-[1.1fr_.9fr]">
      <Panel title="Campaign-link model" caption="A separate trained model predicts whether a pair of observations shares a campaign family.">
        <ColumnChart title="Pair-link test metrics" description={`Family-disjoint test split · ${campaignPairs.toLocaleString()} balanced pairs. Candidate recall proxy is not deployment top-100 recall.`} data={campaignMetricChart}/>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-slate-500"><span>Train families: {splitFamilies.train?.toLocaleString()||'—'}</span><span>Validation: {splitFamilies.validation?.toLocaleString()||'—'}</span><span>Test families: {splitFamilies.test?.toLocaleString()||'—'}</span></div>
        <div className="mt-3 flex flex-wrap gap-1.5">{campaignFeatures.map((feature)=><span key={feature} className="rounded-full bg-slate-100 px-2.5 py-1 text-[9px] text-slate-600">{feature.replaceAll('_',' ')}</span>)}</div>
      </Panel>

      <Panel title="Graph linkages · from pages to campaigns" caption="Latest saved graph run. Nodes are pages and groups; links represent candidate relationships.">
        <LinkageDiagram {...modelLinkData}/>
        <div className="mt-4 grid grid-cols-2 gap-2">{[
          ['Pair average precision', graphPairs.average_precision],
          ['Pair F1', graphPairs.f1],
          ['B-cubed F1', graph.campaign_discovery_metrics?.clustering?.b_cubed?.f1],
          ['Modularity', community.modularity],
        ].map(([label,value])=><div key={label} className="rounded-lg border border-slate-100 px-3 py-2"><p className="text-[10px] text-slate-500">{label}</p><p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">{pct(value)}</p></div>)}</div>
        <Link to="/graph-evaluation" className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#126452]">Open complete Graph AI dashboard <ArrowRight className="h-3.5 w-3.5"/></Link>
      </Panel>
    </section>

    <footer className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white/70 px-4 py-3 text-[10px] leading-4 text-slate-500 shadow-sm"><Waypoints className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400"/><span>URL metrics come from historical domain-grouped five-fold cross-validation. Fusion metrics come from the current phishing-only evaluation slice. Campaign-link scores come from balanced family-held-out pairs. Read each result in the context of its own task and dataset.</span></footer>
  </div></div>;
}
