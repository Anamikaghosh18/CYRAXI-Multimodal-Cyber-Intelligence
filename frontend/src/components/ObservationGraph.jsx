import { useMemo, useState } from 'react';
import { Badge } from './ui/Badge.jsx';
import { Search } from 'lucide-react';

const NODE_COLORS = {
  Observation: '#b93820',
  URL: '#007c91',
  Domain: '#087e72',
  IPAddress: '#4d5fb5',
  AutonomousSystem: '#586775',
  Brand: '#a34270',
  CampaignCandidate: '#9b6700',
  WebPageCapture: '#4c7427',
  ModelRun: '#5962a8',
  Prediction: '#ab3e46',
  EvidenceItem: '#087c91',
};

const DETAIL_LABELS = new Set(['ModelRun', 'Prediction', 'EvidenceItem']);
const DETAIL_RELATIONSHIPS = new Set(['EVALUATED', 'PRODUCED', 'APPLIES_TO', 'SUPPORTED_BY']);
const NODE_WIDTH = 184;
const NODE_HEIGHT = 58;

function primaryLabel(node) {
  return node.labels?.[0] || 'Node';
}

function nodeTitle(node) {
  const properties = node.properties || {};
  return properties.name || properties.raw_url || properties.ip ||
    properties.observation_id || properties.family_id || properties.model_name ||
    properties.verdict || primaryLabel(node);
}

function shortValue(value, maxLength = 29) {
  const text = String(value ?? '');
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

function graphLayout(nodes, edges, rootId) {
  const adjacency = new Map(nodes.map((node) => [node.id, new Set()]));
  for (const edge of edges) {
    adjacency.get(edge.source)?.add(edge.target);
    adjacency.get(edge.target)?.add(edge.source);
  }

  const depth = new Map([[rootId, 0]]);
  const queue = [rootId];
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const nodeId = queue[cursor];
    for (const neighbor of adjacency.get(nodeId) || []) {
      if (!depth.has(neighbor)) {
        depth.set(neighbor, depth.get(nodeId) + 1);
        queue.push(neighbor);
      }
    }
  }

  const layers = new Map();
  for (const node of nodes) {
    if (!depth.has(node.id)) continue;
    const layer = Math.min(depth.get(node.id), 2);
    if (!layers.has(layer)) layers.set(layer, []);
    layers.get(layer).push(node);
  }
  for (const layerNodes of layers.values()) {
    layerNodes.sort((left, right) => {
      const labelOrder = primaryLabel(left).localeCompare(primaryLabel(right));
      return labelOrder || nodeTitle(left).localeCompare(nodeTitle(right));
    });
  }

  const maxRows = Math.max(1, ...[...layers.values()].map((items) => items.length));
  const height = Math.max(420, 88 + maxRows * 92);
  const positions = new Map();
  const xByLayer = [150, 490, 840];
  for (const [layer, layerNodes] of layers) {
    layerNodes.forEach((node, index) => {
      positions.set(node.id, {
        x: xByLayer[layer] || xByLayer[2],
        y: ((index + 1) * height) / (layerNodes.length + 1),
      });
    });
  }
  return { positions, height, depth };
}

export function ObservationGraph({ graph, observationId, isLoading, error }) {
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [selectedRelationship, setSelectedRelationship] = useState('all');
  const [includeModelDetails, setIncludeModelDetails] = useState(false);
  const [search, setSearch] = useState('');

  const allNodes = graph?.nodes || [];
  const allEdges = graph?.edges || [];
  const root = allNodes.find((node) => node.properties?.observation_id === observationId) || allNodes[0];
  const relationshipTypes = useMemo(
    () => [...new Set(allEdges
      .filter((edge) => includeModelDetails || !DETAIL_RELATIONSHIPS.has(edge.type))
      .map((edge) => edge.type))].sort(),
    [allEdges, includeModelDetails],
  );

  const filtered = useMemo(() => {
    const allowedEdges = allEdges.filter((edge) => (
      includeModelDetails || !DETAIL_RELATIONSHIPS.has(edge.type)
    ) && (selectedRelationship === 'all' || edge.type === selectedRelationship));
    const adjacency = new Map(allNodes.map((node) => [node.id, new Set()]));
    for (const edge of allowedEdges) {
      adjacency.get(edge.source)?.add(edge.target);
      adjacency.get(edge.target)?.add(edge.source);
    }

    const reachable = new Set(root ? [root.id] : []);
    const queue = root ? [{ id: root.id, depth: 0 }] : [];
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const current = queue[cursor];
      if (current.depth >= 2) continue;
      for (const neighbor of adjacency.get(current.id) || []) {
        if (reachable.has(neighbor)) continue;
        reachable.add(neighbor);
        queue.push({ id: neighbor, depth: current.depth + 1 });
      }
    }

    const query = search.trim().toLowerCase();
    const visibleNodes = allNodes.filter((node) => {
      if (!reachable.has(node.id)) return false;
      if (!includeModelDetails && node.labels?.some((label) => DETAIL_LABELS.has(label))) return false;
      if (!query) return true;
      return `${node.labels?.join(' ')} ${nodeTitle(node)} ${JSON.stringify(node.properties || {})}`
        .toLowerCase().includes(query);
    });
    const visibleIds = new Set(visibleNodes.map((node) => node.id));
    const visibleEdges = allowedEdges.filter((edge) => (
      visibleIds.has(edge.source) && visibleIds.has(edge.target)
    ));
    return { nodes: visibleNodes, edges: visibleEdges };
  }, [allNodes, allEdges, root, selectedRelationship, includeModelDetails, search]);

  const layout = useMemo(
    () => graphLayout(filtered.nodes, filtered.edges, root?.id),
    [filtered.nodes, filtered.edges, root],
  );
  const selected = filtered.nodes.find((node) => node.id === selectedNodeId) || root;
  const rootLabel = root ? nodeTitle(root) : '';

  return (
    <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white">
      <header className="flex flex-col gap-4 border-b border-neutral-200 px-4 py-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-base font-semibold text-neutral-900">Graph neighborhood</h2>
          <p className="mt-1 text-xs text-neutral-500">
            {graph ? `${filtered.nodes.length} of ${graph.node_count} nodes · ${filtered.edges.length} of ${graph.edge_count} links` : 'Entity and relationship data from Neo4j'}
            {rootLabel ? ` · rooted at ${shortValue(rootLabel, 42)}` : ''}
          </p>
        </div>
        {graph && graph.edge_count > 0 && (
          <div className="grid gap-3 sm:grid-cols-2 lg:flex lg:items-center">
            <label className="flex items-center gap-2 text-xs text-neutral-700">
              <input
                type="checkbox"
                checked={includeModelDetails}
                onChange={(event) => setIncludeModelDetails(event.target.checked)}
                className="h-4 w-4 accent-primary-700"
              />
              Include model/evidence lineage
            </label>
            <label className="relative block">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-neutral-400" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Find node"
                aria-label="Find graph node"
                className="h-8 w-full rounded-md border border-neutral-300 bg-white pl-8 pr-2 text-xs text-neutral-800 placeholder:text-neutral-400 sm:w-40"
              />
            </label>
            <label className="flex items-center gap-2 text-xs text-neutral-600">
              <span className="sr-only">Filter relationship type</span>
              <select
                value={selectedRelationship}
                onChange={(event) => setSelectedRelationship(event.target.value)}
                className="h-8 rounded-md border border-neutral-300 bg-white px-2 text-xs text-neutral-800"
              >
                <option value="all">All relationships</option>
                {relationshipTypes.map((type) => <option key={type} value={type}>{type.replaceAll('_', ' ')}</option>)}
              </select>
            </label>
          </div>
        )}
      </header>

      {isLoading ? (
        <div className="p-12 text-center text-sm text-neutral-500">Loading graph from Neo4j…</div>
      ) : error ? (
        <div className="p-8 text-sm text-rose-700">Graph unavailable: {error.message}</div>
      ) : allNodes.length === 0 ? (
        <div className="p-10 text-center">
          <p className="font-medium text-neutral-800">No graph entities returned</p>
          <p className="mt-1 text-sm text-neutral-500">This observation has no stored Neo4j neighborhood.</p>
        </div>
      ) : filtered.nodes.length === 0 ? (
        <div className="p-10 text-center text-sm text-neutral-500">No nodes match the current filters.</div>
      ) : (
        <div className="grid xl:grid-cols-[minmax(0,1fr)_260px]">
          <div className="overflow-auto bg-[#f7f9fc]">
            <svg
              viewBox={`0 0 1010 ${layout.height}`}
              className="min-h-[420px] min-w-[760px] w-full"
              style={{ height: `${Math.min(layout.height, 980)}px` }}
              role="img"
              aria-label="Filtered graph of entities and relationships connected to this observation"
            >
              {[150, 490, 840].map((x, index) => (
                <text key={x} x={x} y="24" textAnchor="middle" fill="#718096" fontSize="10" fontWeight="700">
                  {['OBSERVATION', 'DIRECT CONNECTIONS', 'SECOND-HOP ENTITIES'][index]}
                </text>
              ))}
              {filtered.edges.map((edge) => {
                const source = layout.positions.get(edge.source);
                const target = layout.positions.get(edge.target);
                if (!source || !target) return null;
                const forward = target.x >= source.x;
                const startX = source.x + (forward ? NODE_WIDTH / 2 : -NODE_WIDTH / 2);
                const endX = target.x + (forward ? -NODE_WIDTH / 2 : NODE_WIDTH / 2);
                const controlX = (startX + endX) / 2;
                const active = selectedNodeId && (edge.source === selectedNodeId || edge.target === selectedNodeId);
                return (
                  <g key={edge.id}>
                    <title>{edge.type.replaceAll('_', ' ')}</title>
                    <path
                      d={`M ${startX} ${source.y} C ${controlX} ${source.y}, ${controlX} ${target.y}, ${endX} ${target.y}`}
                      fill="none"
                      stroke={active ? '#147d78' : '#bac5d1'}
                      strokeWidth={active ? 2.5 : 1.4}
                      opacity={active || !selectedNodeId ? 0.9 : 0.25}
                    />
                  </g>
                );
              })}
              {filtered.nodes.map((node) => {
                const point = layout.positions.get(node.id);
                if (!point) return null;
                const label = primaryLabel(node);
                const selectedNode = selected?.id === node.id;
                const isRoot = root?.id === node.id;
                return (
                  <g
                    key={node.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`${label}: ${nodeTitle(node)}`}
                    onClick={() => setSelectedNodeId(node.id)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') setSelectedNodeId(node.id);
                    }}
                    className="cursor-pointer"
                  >
                    <rect
                      x={point.x - NODE_WIDTH / 2}
                      y={point.y - NODE_HEIGHT / 2}
                      width={NODE_WIDTH}
                      height={NODE_HEIGHT}
                      rx="8"
                      fill={selectedNode ? '#fff' : '#fff'}
                      stroke={isRoot ? '#b93820' : selectedNode ? '#147d78' : '#cbd5e1'}
                      strokeWidth={isRoot || selectedNode ? 2 : 1}
                    />
                    <rect x={point.x - NODE_WIDTH / 2} y={point.y - NODE_HEIGHT / 2} width="5" height={NODE_HEIGHT} rx="2" fill={NODE_COLORS[label] || '#64748b'} />
                    <text x={point.x - NODE_WIDTH / 2 + 14} y={point.y - 5} fill={NODE_COLORS[label] || '#475569'} fontSize="9" fontWeight="700">
                      {label.replaceAll('_', ' ').toUpperCase()}
                    </text>
                    <text x={point.x - NODE_WIDTH / 2 + 14} y={point.y + 13} fill="#243244" fontSize="11" fontWeight="600">
                      {shortValue(nodeTitle(node), 26)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
          <aside className="border-t border-neutral-200 p-4 xl:border-l xl:border-t-0">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Selected entity</h3>
            {selected ? (
              <>
                <div className="mt-2"><Badge variant="info">{selected.labels?.join(' · ') || 'Node'}</Badge></div>
                <p className="mt-2 break-all text-sm font-semibold text-neutral-900">{nodeTitle(selected)}</p>
                <dl className="mt-4 max-h-[360px] space-y-3 overflow-auto">
                  {Object.entries(selected.properties || {}).filter(([, value]) => value != null && value !== '').slice(0, 10).map(([key, value]) => (
                    <div key={key}>
                      <dt className="text-[10px] uppercase tracking-wide text-neutral-400">{key.replaceAll('_', ' ')}</dt>
                      <dd className="mt-0.5 break-all text-xs text-neutral-700">{typeof value === 'object' ? JSON.stringify(value) : String(value)}</dd>
                    </div>
                  ))}
                </dl>
              </>
            ) : <p className="mt-2 text-sm text-neutral-500">Select an entity in the graph.</p>}
          </aside>
        </div>
      )}
      {graph?.edges?.length > 0 && (
        <footer className="flex flex-wrap gap-x-4 gap-y-2 border-t border-neutral-200 px-4 py-3 text-[10px] text-neutral-500">
          {[...new Set(filtered.nodes.flatMap((node) => node.labels || []))].map((label) => (
            <span key={label} className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full" style={{ backgroundColor: NODE_COLORS[label] || '#94a3b8' }} />{label.replaceAll('_', ' ')}</span>
          ))}
        </footer>
      )}
    </section>
  );
}
