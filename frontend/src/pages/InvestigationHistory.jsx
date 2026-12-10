import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowRight, Clock3, FileSearch2, Loader2, Search, ShieldCheck } from 'lucide-react';
import { investigationApi } from '../lib/api.js';
import { Badge } from '../components/ui/Badge.jsx';
import { defangUrl, formatDate, formatDuration, truncateId } from '../lib/utils.js';

const EMPTY_REPORTS = [];

export function InvestigationHistory() {
  const [search, setSearch] = useState('');
  const { data, isLoading, error } = useQuery({ queryKey: ['investigations'], queryFn: () => investigationApi.listInvestigations(100) });
  const all = data?.data?.investigations || EMPTY_REPORTS;
  const filtered = useMemo(() => {
    const value = search.trim().toLowerCase();
    return all.filter((row) => !value || `${row.observation_id || ''} ${row.input_value || ''}`.toLowerCase().includes(value));
  }, [all, search]);

  return <div className="px-4 py-6 sm:px-8 sm:py-9"><div className="mx-auto max-w-5xl space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-wider text-[#167663]">Workspace</p><h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">Saved reports</h1><p className="mt-2 text-sm text-slate-600">Open an investigation to review its evidence and related pages.</p></div><Link to="/investigate" className="inline-flex items-center gap-2 rounded-xl bg-[#145b4d] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#10493e]"><FileSearch2 className="h-4 w-4" />New investigation</Link></header>
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6"><div><h2 className="text-base font-semibold text-slate-900">Investigation history</h2><p className="mt-1 text-sm text-slate-500">{isLoading ? 'Loading reports…' : `${filtered.length} ${filtered.length === 1 ? 'report' : 'reports'}`}</p></div><label className="relative block w-full sm:max-w-sm"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by address or record ID" className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-3 text-sm outline-none focus:border-[#4b9a87] focus:ring-2 focus:ring-[#e2f0ec]" /></label></div>
      {isLoading ? <div className="flex justify-center p-12"><Loader2 className="h-6 w-6 animate-spin text-[#167663]" /></div> : error ? <div className="m-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">Reports could not be loaded: {error.message}</div> : filtered.length === 0 ? <div className="p-10 text-center"><span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#eef5f2] text-[#167663]"><ShieldCheck className="h-6 w-6" /></span><p className="mt-4 text-base font-semibold text-slate-900">{search ? 'No matching reports' : 'No saved reports yet'}</p><p className="mx-auto mt-1 max-w-md text-sm text-slate-500">{search ? 'Try searching with another address or record ID.' : 'Run an investigation to create a report, or explore the recorded sample case.'}</p>{!search && <Link to="/demo" className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-[#126452]">See the sample case <ArrowRight className="h-4 w-4" /></Link>}</div> : <div className="divide-y divide-slate-100">{filtered.map((row) => <Link key={row.investigation_id} to={`/report/${row.investigation_id}`} className="group flex flex-col gap-3 px-5 py-4 transition hover:bg-[#f8fbf9] sm:flex-row sm:items-center sm:px-6"><div className="flex min-w-0 flex-1 items-start gap-3"><span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#eef5f2] text-[#167663]"><FileSearch2 className="h-4 w-4" /></span><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-900">{row.input_type === 'url' ? defangUrl(row.input_value) : `Archive record ${truncateId(row.observation_id, 32)}`}</p><p className="mt-1 text-xs text-slate-500">Record {truncateId(row.observation_id, 24)}</p></div></div><div className="flex items-center gap-3 pl-12 text-xs text-slate-500 sm:pl-0"><span className="inline-flex items-center gap-1.5"><Clock3 className="h-3.5 w-3.5" />{formatDate(row.created_at)}</span><Badge variant={row.status === 'success' ? 'success' : 'warning'}>{row.status === 'success' ? 'Complete' : 'Review needed'}</Badge><span>{formatDuration(row.runtime_ms)}</span><ArrowRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-1 group-hover:text-[#167663]" /></div></Link>)}</div>}
    </section>
    <p className="text-xs leading-5 text-slate-500">Reports show analysis of the saved archive record. Results depend on which page and screenshot artifacts were available.</p>
  </div></div>;
}
