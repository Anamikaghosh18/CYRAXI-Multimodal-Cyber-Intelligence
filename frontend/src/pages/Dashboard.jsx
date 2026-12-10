import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, Clock3, Search, ShieldAlert } from 'lucide-react';
import { investigationApi } from '../lib/api.js';
import { defangUrl, formatDate, truncateId } from '../lib/utils.js';

export function Dashboard() {
  const runsQuery = useQuery({ queryKey: ['investigations'], queryFn: () => investigationApi.listInvestigations(10) });
  const runs = runsQuery.data?.data?.investigations || [];

  return (
    <div className="px-4 py-6 sm:px-7 sm:py-9 xl:px-10">
      <div className="mx-auto max-w-5xl space-y-8">
        <header className="max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-[.14em] text-teal-700">CYRAXI · phishing investigations</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl">Find out what makes a site suspicious.</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">Review clues from a web address, page content, and screenshot text. Then see whether the site may be connected to other suspicious pages.</p>
        </header>

        <section className="grid gap-4 md:grid-cols-2">
          <Link to="/demo" className="group rounded-2xl bg-[#0b1220] p-6 text-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-300/15 text-teal-200"><ShieldAlert className="h-5 w-5" /></span>
            <h2 className="mt-5 text-lg font-semibold">See a sample investigation</h2>
            <p className="mt-2 max-w-sm text-sm leading-5 text-slate-300">Walk through a saved phishing example and see the evidence behind its result.</p>
            <span className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-teal-200">Open sample <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" /></span>
          </Link>
          <Link to="/investigate" className="group rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><Search className="h-5 w-5" /></span>
            <h2 className="mt-5 text-lg font-semibold text-slate-950">Check an archive record</h2>
            <p className="mt-2 max-w-sm text-sm leading-5 text-slate-600">Choose saved records from the project archive and review the evidence found for each one.</p>
            <span className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-teal-800">Start investigation <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" /></span>
          </Link>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-base font-semibold text-slate-950">What happens during an investigation?</h2>
          <div className="mt-5 grid gap-5 sm:grid-cols-3">
            {[
              ['1', 'Check the address', 'Look for unusual patterns in the web address.'],
              ['2', 'Read the page clues', 'Check page forms, text, and available screenshots.'],
              ['3', 'Find related pages', 'Group pages that share meaningful infrastructure or evidence.'],
            ].map(([number, title, copy]) => <div key={number} className="flex gap-3"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-50 text-sm font-semibold text-teal-800">{number}</span><div><h3 className="text-sm font-semibold text-slate-900">{title}</h3><p className="mt-1 text-sm leading-5 text-slate-500">{copy}</p></div></div>)}
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><h2 className="text-base font-semibold text-slate-950">Recent investigations</h2><p className="mt-1 text-sm text-slate-500">Your saved analysis reports</p></div><Link to="/history" className="text-sm font-semibold text-teal-800">View all</Link></div>
          {runsQuery.isLoading ? <p className="p-5 text-sm text-slate-500">Loading saved reports…</p> : runs.length === 0 ? <div className="p-6 text-center"><Clock3 className="mx-auto h-6 w-6 text-slate-400" /><p className="mt-3 text-sm font-semibold text-slate-800">No investigations yet</p><p className="mt-1 text-sm text-slate-500">Start with the sample case to see how the platform works.</p><Link to="/demo" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-teal-800">View sample <ArrowRight className="h-4 w-4" /></Link></div> : <div className="divide-y divide-slate-100">{runs.slice(0, 5).map((run) => <Link key={run.investigation_id} to={`/report/${run.investigation_id}`} className="flex items-center justify-between gap-4 px-5 py-4 transition hover:bg-slate-50"><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-800">{run.input_type === 'url' ? defangUrl(run.input_value) : `Archive record ${truncateId(run.observation_id, 24)}`}</p><p className="mt-1 text-xs text-slate-500">{formatDate(run.created_at)}</p></div><span className="inline-flex shrink-0 items-center gap-1 text-xs text-slate-500"><CheckCircle2 className="h-3.5 w-3.5" />{run.status === 'success' ? 'Complete' : 'Needs attention'}</span></Link>)}</div>}
        </section>

        <p className="text-center text-xs text-slate-400">Research prototype · The sample case is a recorded archive result, not a live threat check.</p>
      </div>
    </div>
  );
}
