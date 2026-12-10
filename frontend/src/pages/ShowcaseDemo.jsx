import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Activity, ArrowRight, CircleDot, Database,
  ExternalLink, GitBranch, Play, ShieldAlert, Sparkles,
} from 'lucide-react';
import { Badge } from '../components/ui/Badge.jsx';
import { investigationApi } from '../lib/api.js';
import { recordedEvaluation, showcaseCase } from '../data/showcase.js';

const nodes = [
  { id: 'observation', x: 110, y: 170, label: 'OBSERVATION', value: showcaseCase.observationId.slice(0, 15), color: '#5eead4', detail: 'Phishpedia capture · source label: phishing' },
  { id: 'domain', x: 330, y: 95, label: 'DOMAIN', value: showcaseCase.domain, color: '#a3e635', detail: 'Registered domain in the captured URL' },
  { id: 'ip', x: 330, y: 250, label: 'IP ADDRESS', value: showcaseCase.ip, color: '#93c5fd', detail: `Network mapping · ${showcaseCase.geo}` },
  { id: 'asn', x: 550, y: 250, label: 'AUTONOMOUS SYSTEM', value: showcaseCase.asn, color: '#c4b5fd', detail: showcaseCase.asnName },
  { id: 'brand', x: 550, y: 95, label: 'DATASET TARGET', value: showcaseCase.targetBrand, color: '#f9a8d4', detail: 'Source annotation only; not inferred brand attribution' },
  { id: 'capture', x: 770, y: 170, label: 'WEB CAPTURE', value: 'HTML · screenshot', color: '#fdba74', detail: 'Page title, password form, iframe, and OCR evidence' },
];
const edges = [
  ['observation', 'domain', 'CAPTURED_URL'], ['observation', 'ip', 'RESOLVES_TO'],
  ['ip', 'asn', 'ANNOUNCED_BY'], ['observation', 'brand', 'SOURCE_LABEL'],
  ['observation', 'capture', 'HAS_EVIDENCE'], ['domain', 'capture', 'HOSTED_CAPTURE'],
];

function SectionHeading({ eyebrow, title, detail, action }) {
  return <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-teal-700">{eyebrow}</p><h2 className="mt-1 text-lg font-semibold tracking-tight text-slate-950">{title}</h2>{detail && <p className="mt-1 text-xs text-slate-500">{detail}</p>}</div>{action}</div>;
}

function EntityMap({ selected, onSelect }) {
  const lookup = Object.fromEntries(nodes.map((node) => [node.id, node]));
  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-[#0b1220]">
      <div className="absolute inset-0 opacity-50" style={{ backgroundImage: 'radial-gradient(#334155 0.7px, transparent 0.7px)', backgroundSize: '18px 18px' }} />
      <div className="relative overflow-x-auto">
        <svg viewBox="0 0 890 350" className="h-[310px] min-w-[800px] w-full" role="img" aria-label="Entity and evidence relationships for the demonstration observation">
          <defs><linearGradient id="edgeGlow" x1="0" x2="1"><stop offset="0" stopColor="#2dd4bf" stopOpacity=".72" /><stop offset="1" stopColor="#94a3b8" stopOpacity=".45" /></linearGradient></defs>
          {edges.map(([from, to, label]) => {
            const a = lookup[from]; const b = lookup[to];
            const active = selected === from || selected === to;
            return <g key={`${from}-${to}`}><path d={`M ${a.x} ${a.y} C ${(a.x + b.x) / 2} ${a.y}, ${(a.x + b.x) / 2} ${b.y}, ${b.x} ${b.y}`} fill="none" stroke={active ? '#5eead4' : 'url(#edgeGlow)'} strokeWidth={active ? 2 : 1.3} strokeDasharray={label === 'SOURCE_LABEL' ? '4 5' : undefined} opacity={active ? 1 : .58} /><text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 8} fill="#94a3b8" textAnchor="middle" fontSize="8" letterSpacing="1.2">{label}</text></g>;
          })}
          {nodes.map((node) => <g key={node.id} onClick={() => onSelect(node.id)} onKeyDown={(event) => { if (event.key === 'Enter') onSelect(node.id); }} role="button" tabIndex={0} className="cursor-pointer">
            <rect x={node.x - 84} y={node.y - 27} width="168" height="54" rx="12" fill={selected === node.id ? '#172b3b' : '#111c2d'} stroke={selected === node.id ? node.color : '#334155'} strokeWidth={selected === node.id ? 1.5 : 1} />
            <circle cx={node.x - 68} cy={node.y} r="4" fill={node.color} />
            <text x={node.x - 57} y={node.y - 5} fill="#94a3b8" fontSize="8" fontWeight="700" letterSpacing="1.2">{node.label}</text>
            <text x={node.x - 57} y={node.y + 10} fill="#f8fafc" fontSize="10" fontWeight="600">{node.value.length > 23 ? `${node.value.slice(0, 22)}…` : node.value}</text>
          </g>)}
        </svg>
      </div>
      <div className="relative flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-4 py-3">
        <div className="flex items-center gap-2 text-[11px] text-slate-400"><CircleDot className="h-3.5 w-3.5 text-teal-300" />{lookup[selected]?.detail}</div>
        <span className="text-[9px] uppercase tracking-[0.15em] text-slate-500">Observed relationships · no family label used</span>
      </div>
    </div>
  );
}

function ProgressMetric({ label, value, scope, tone = 'bg-teal-600' }) {
  const width = Math.max(2, Math.min(100, value * 100));
  return <div className="py-3"><div className="flex items-center justify-between gap-3"><span className="text-xs font-medium text-slate-700">{label}</span><span className="font-mono text-xs font-semibold text-slate-900">{(value * 100).toFixed(1)}%</span></div><div className="mt-2 h-1.5 rounded-full bg-slate-100"><div className={`h-full rounded-full ${tone}`} style={{ width: `${width}%` }} /></div><p className="mt-1.5 text-[10px] text-slate-400">{scope}</p></div>;
}

export function ShowcaseDemo() {
  const [selectedNode, setSelectedNode] = useState('observation');
  const runMutation = useMutation({ mutationFn: () => investigationApi.analyze(showcaseCase.observationId), });
  const reportId = runMutation.data?.data?.investigation_id;
  const fusion = showcaseCase.evidence.fusion;

  return (
    <div className="min-h-screen px-4 py-5 sm:px-7 sm:py-8 xl:px-10">
      <div className="mx-auto max-w-5xl space-y-7">
        <header className="fade-in relative overflow-hidden rounded-[28px] bg-[#0b0d12] px-6 py-7 text-white shadow-[0_24px_70px_rgba(15,23,42,.18)] sm:px-9 sm:py-9">
          <div className="absolute -right-12 -top-28 h-80 w-80 rounded-full bg-teal-400/10 blur-3xl" />
          <div className="relative flex flex-col justify-between gap-7 lg:flex-row lg:items-end">
            <div className="max-w-3xl"><div className="flex flex-wrap items-center gap-2"><span className="inline-flex items-center gap-1.5 rounded-full border border-teal-300/20 bg-teal-300/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-teal-200"><Sparkles className="h-3 w-3" /> Guided case replay</span><span className="text-[10px] font-medium uppercase tracking-[0.14em] text-slate-500">{showcaseCase.source}</span></div>
              <h1 className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl">This saved page was flagged as phishing.</h1>
              <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300">The page looked like an IONOS sign-in page and asked for account details. Here are the clues behind the result.</p>
              <div className="mt-5 flex flex-wrap items-center gap-2"><Badge variant="success">Dataset label: phishing</Badge><span className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] text-slate-300">Capture · {new Date(showcaseCase.capturedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })}</span></div>
            </div>
            <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur">
              <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.14em] text-slate-400"><span>Recorded result</span><span className="inline-flex items-center gap-1 text-teal-200"><ShieldAlert className="h-3.5 w-3.5" />Likely phishing</span></div>
              <div className="mt-3 flex items-baseline gap-2"><span className="text-4xl font-semibold tracking-tight">{(fusion.score * 100).toFixed(1)}</span><span className="text-sm text-slate-400">/ 100 baseline score</span></div>
              <p className="mt-3 text-[10px] leading-4 text-slate-400">This is a rule based score, not a probability that a site is malicious.</p>
            </div>
          </div>
        </header>

        <section className="grid gap-4">
          <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <SectionHeading eyebrow="Why it was flagged" title="Three clues from the saved page" detail="This is a recorded example from the project dataset." />
            <div className="rounded-xl bg-slate-950 px-4 py-3.5"><p className="font-mono text-xs leading-5 text-teal-100 sm:text-sm">{showcaseCase.defangedUrl}</p></div>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-100 p-4"><p className="text-sm font-semibold text-slate-900">Unusual web address</p><p className="mt-2 text-sm leading-5 text-slate-600">The address is unusually long and contains patterns often worth checking.</p></div>
              <div className="rounded-xl border border-slate-100 p-4"><p className="text-sm font-semibold text-slate-900">Sign-in form detected</p><p className="mt-2 text-sm leading-5 text-slate-600">The page had a password form and a title resembling an IONOS login page.</p></div>
              <div className="rounded-xl border border-slate-100 p-4"><p className="text-sm font-semibold text-slate-900">Screenshot text matched</p><p className="mt-2 text-sm leading-5 text-slate-600">Text such as “password”, “login”, and “email” appeared in the screenshot.</p></div>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
              <button type="button" onClick={() => runMutation.mutate()} disabled={runMutation.isPending} className="primary-button px-4 py-2.5 text-xs"><Play className="h-3.5 w-3.5" />{runMutation.isPending ? 'Running live investigation…' : 'Run this case live'}</button>
              <span className="text-[10px] text-slate-400">Uses the connected investigation API and local archive</span>
              {reportId && <Link to={`/report/${reportId}`} className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700">Open saved report <ExternalLink className="h-3 w-3" /></Link>}
              {runMutation.isError && <p className="w-full text-xs text-rose-700">Live run unavailable: {runMutation.error?.response?.data?.detail || runMutation.error.message}. The recorded replay remains available.</p>}
            </div>
          </article>

        </section>

        <details className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <summary className="cursor-pointer list-none text-sm font-semibold text-slate-900 marker:hidden">Technical details and research metrics <span className="ml-2 text-xs font-normal text-slate-500">Open for model scores, graph links, and evaluation limits</span></summary>
          <div className="mt-6 space-y-7">
          <section className="rounded-xl border border-slate-100 p-4">
            <SectionHeading eyebrow="Model scores" title="Evidence by modality" detail="These are heuristic scores, not probabilities." />
            <div className="space-y-3"><ProgressMetric label="Web address clues" value={showcaseCase.evidence.url.score} scope="Address pattern score" /><ProgressMetric label="Page content clues" value={showcaseCase.evidence.html.score} scope="Form, title, and page structure" /><ProgressMetric label="Combined baseline score" value={fusion.score} scope="Configured URL and HTML weights" tone="bg-lime-600" /><p className="text-xs text-slate-500">Screenshot text: {showcaseCase.evidence.ocr.signals.join(', ')}. OCR supports the review but does not contribute to the numeric score.</p></div>
          </section>
          <section>
          <SectionHeading eyebrow="02 · Graph reasoning" title="Follow the evidence through the graph" detail="Select a node to inspect its source. The target-brand node is explicitly an archive annotation." action={<span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-1 text-[10px] font-semibold text-teal-800"><GitBranch className="h-3.5 w-3.5" />6 entities · 6 relationships</span>} />
          <EntityMap selected={selectedNode} onSelect={setSelectedNode} />
          </section>

          <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <SectionHeading eyebrow="03 · Campaign discovery" title="How the graph model was evaluated" detail="A separate task from deciding whether a page is phishing." />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[
              ['Average precision', recordedEvaluation.campaign.averagePrecision], ['ROC-AUC', recordedEvaluation.campaign.rocAuc], ['Pair F1', recordedEvaluation.campaign.f1], ['Precision @ 10', recordedEvaluation.campaign.precisionAt10],
            ].map(([label, value]) => <div key={label} className="rounded-xl bg-slate-50 p-3"><p className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{Number(value).toFixed(3)}</p></div>)}</div>
            <p className="mt-4 text-[10px] leading-5 text-slate-500">Family-disjoint 70/15/15 split · {recordedEvaluation.campaign.testPairs.toLocaleString()} balanced sampled test pairs. Features use URL/network metadata plus HTML/screenshot availability. These are not deployment prevalence estimates.</p>
            <Link to="/metrics" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900">Explore all evaluation metrics <ArrowRight className="h-3.5 w-3.5" /></Link>
          </article>
          <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <SectionHeading eyebrow="Research honesty" title="Detection benchmark status" detail={`Latest measured slice · ${recordedEvaluation.date}`} />
            <div className="grid grid-cols-3 gap-2">{[
              ['URL recall', recordedEvaluation.detection.urlRecall], ['HTML recall', recordedEvaluation.detection.htmlRecall], ['Fusion recall', recordedEvaluation.detection.fusionRecall],
            ].map(([label, value]) => <div key={label} className="rounded-xl border border-rose-100 bg-rose-50/60 p-3"><p className="text-[9px] font-semibold uppercase tracking-wider text-rose-700">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{(value * 100).toFixed(1)}%</p><p className="mt-1 text-[9px] text-slate-500">phishing recall</p></div>)}</div>
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[10px] leading-4 text-amber-900"><Activity className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span><strong>100 phishing-only records.</strong> Specificity, precision, ROC-AUC, PR-AUC, and calibration are unavailable. Fusion recall is low and needs a benign-containing validation set before threshold tuning.</span></div>
          </article>
          </section>
          </div>
        </details>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 py-4 text-[10px] text-slate-400"><span>CYRAXI Research Workbench · Recorded evidence run, {recordedEvaluation.date}</span><span className="inline-flex items-center gap-1.5"><Database className="h-3.5 w-3.5" />Dataset labels and model outputs shown separately</span></footer>
      </div>
    </div>
  );
}
