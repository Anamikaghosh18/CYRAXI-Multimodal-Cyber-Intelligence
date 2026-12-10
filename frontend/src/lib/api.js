import axios from 'axios';

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? '' : 'http://localhost:8002');
const graphApiBaseUrl = import.meta.env.VITE_GRAPH_API_URL || 'http://localhost:8001';
const investigationClient = axios.create({
  baseURL: `${apiBaseUrl}/api/v1/investigation`,
  timeout: 30000,
});
const graphClient = axios.create({ baseURL: `${graphApiBaseUrl}/api/v1/graph`, timeout: 15000 });

export const investigationApi = {
  health: () => axios.get(`${apiBaseUrl}/health`),
  analyze: (inputValue, inputType = 'observation_id', limitRelated = 10) =>
    investigationClient.post('/analyze', null, {
      params: { input_value: inputValue, input_type: inputType, limit_related: limitRelated },
    }),
  getInvestigation: (id) => investigationClient.get(`/${encodeURIComponent(id)}`),
  listInvestigations: (limit = 50) => investigationClient.get('', { params: { limit } }),
  getMetrics: () => investigationClient.get('/metrics'),
  getModelMetrics: () => investigationClient.get('/model-metrics'),
  startEvaluationRun: (payload) => investigationClient.post('/evaluation-runs', payload, { timeout: 30000 }),
  getEvaluationRun: (runId) => investigationClient.get(`/evaluation-runs/${encodeURIComponent(runId)}`, { timeout: 15000 }),
};

export const archiveApi = {
  listObservations: (options = {}) => investigationClient.get('/archive/observations', {
    params: options,
    timeout: 120000,
  }),
  runExperiment: (experiment) => investigationClient.post('/archive/run', experiment, {
    timeout: 300000,
  }),
};

export const graphApi = {
  health: () => axios.get('http://localhost:8001/health', { timeout: 5000 }),
  observationNeighborhood: (observationId, limit = 150) =>
    graphClient.get(`/observation/${encodeURIComponent(observationId)}`, { params: { limit } }),
};
