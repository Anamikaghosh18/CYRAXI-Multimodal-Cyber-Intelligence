import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { archiveApi, graphApi } from '../lib/api.js';
import { ObservationGraph } from './ObservationGraph.jsx';

const PAGE_SIZE = 25;

function errorText(error) {
  return error?.response?.data?.detail || error?.message || 'The graph data could not be loaded.';
}

function observationLabel(observation) {
  const identity = observation.target_brand || observation.brand || observation.domain || 'Unlabeled page';
  const timestamp = Date.parse(observation.captured_at || '');
  const observedAt = Number.isNaN(timestamp)
    ? ''
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(timestamp);
  return observedAt ? `${identity} · ${observedAt}` : identity;
}

export function GraphExplorer() {
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [observationId, setObservationId] = useState('');
  const observationsQuery = useQuery({
    queryKey: ['graph-explorer-observations', search, offset],
    queryFn: () => archiveApi.listObservations({ limit: PAGE_SIZE, offset, search }),
    staleTime: 60000,
  });
  const graphQuery = useQuery({
    queryKey: ['graph-explorer-neighborhood', observationId],
    queryFn: () => graphApi.observationNeighborhood(observationId),
    enabled: Boolean(observationId),
  });
  const observations = observationsQuery.data?.data?.observations || [];
  const hasMore = observationsQuery.data?.data?.has_more || false;

  function applySearch(event) {
    event.preventDefault();
    setObservationId('');
    setOffset(0);
    setSearch(searchDraft.trim());
  }

  function changePage(nextOffset) {
    setObservationId('');
    setOffset(nextOffset);
  }

  return (
    <details className="surface-card rounded-2xl">
      <summary className="cursor-pointer px-5 py-4 text-sm font-semibold text-slate-900 sm:px-6">
        Explore live graph nodes and links
        <span className="ml-2 font-normal text-slate-500">Browse saved observations and inspect their Neo4j neighborhood</span>
      </summary>
      <div className="border-t border-slate-200 p-4 sm:p-6">
        <form onSubmit={applySearch} className="flex gap-2">
          <label className="relative min-w-0 flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder="Search brand, domain, or record"
              aria-label="Search graph observations"
              className="w-full rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-sm text-slate-800"
            />
          </label>
          <button type="submit" className="rounded-lg bg-slate-800 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-700">Search</button>
        </form>

        <div className="mt-3 grid gap-4">
          <div className="min-w-0 max-w-2xl">
            <label className="block text-xs font-medium text-slate-600" htmlFor="graph-explorer-observation">Saved observation</label>
            <select
              id="graph-explorer-observation"
              value={observationId}
              onChange={(event) => setObservationId(event.target.value)}
              disabled={observationsQuery.isLoading || observations.length === 0}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800"
            >
              <option value="">Choose an observation…</option>
              {observations.map((observation) => (
                <option key={observation.observation_id} value={observation.observation_id}>
                  {observationLabel(observation)}
                </option>
              ))}
            </select>
            {observationsQuery.isLoading ? <p className="mt-2 text-xs text-slate-500">Loading saved observations…</p> : null}
            {observationsQuery.isError ? <p className="mt-2 text-xs text-rose-700">Could not load observations: {errorText(observationsQuery.error)}</p> : null}
            {!observationsQuery.isLoading && !observationsQuery.isError && observations.length === 0 ? <p className="mt-2 text-xs text-slate-500">No saved observations match this search.</p> : null}
            <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
              <span>{observationsQuery.data?.data?.matched_count ?? observations.length} matches</span>
              <span className="flex gap-1">
                <button type="button" aria-label="Previous observation page" disabled={offset === 0 || observationsQuery.isLoading} onClick={() => changePage(Math.max(0, offset - PAGE_SIZE))} className="rounded border border-slate-200 p-1 disabled:opacity-40"><ChevronLeft className="h-3.5 w-3.5" /></button>
                <button type="button" aria-label="Next observation page" disabled={!hasMore || observationsQuery.isLoading} onClick={() => changePage(offset + PAGE_SIZE)} className="rounded border border-slate-200 p-1 disabled:opacity-40"><ChevronRight className="h-3.5 w-3.5" /></button>
              </span>
            </div>
          </div>
          <div className="min-w-0">
            {observationId ? (
              <ObservationGraph graph={graphQuery.data?.data} observationId={observationId} isLoading={graphQuery.isLoading} error={graphQuery.error} initialSecondHop={false} />
            ) : (
              <div className="flex min-h-44 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500">
                Choose a saved observation to view its connected nodes and relationships.
              </div>
            )}
          </div>
        </div>
      </div>
    </details>
  );
}