import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Layout } from './components/Layout.jsx';
import { NewInvestigation } from './pages/NewInvestigation.jsx';
import { InvestigationReport } from './pages/InvestigationReport.jsx';
import { InvestigationHistory } from './pages/InvestigationHistory.jsx';
import { ShowcaseDemo } from './pages/ShowcaseDemo.jsx';
import { RunEvaluation } from './pages/RunEvaluation.jsx';
import { GraphEvaluation } from './pages/GraphEvaluation.jsx';
import { CampaignModelMetrics } from './pages/CampaignModelMetrics.jsx';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Layout>
          <Routes>
            <Route path="/" element={<RunEvaluation />} />
            <Route path="/models" element={<Navigate to="/model-metrics" replace />} />
            <Route path="/metrics" element={<Navigate to="/model-metrics" replace />} />
            <Route path="/model-metrics" element={<CampaignModelMetrics />} />
            <Route path="/home" element={<Navigate to="/" replace />} />
            <Route path="/demo" element={<ShowcaseDemo />} />
            <Route path="/evaluation" element={<Navigate to="/" replace />} />
            <Route path="/graph-evaluation" element={<GraphEvaluation />} />
            <Route path="/investigate" element={<NewInvestigation />} />
            <Route path="/report/:id" element={<InvestigationReport />} />
            <Route path="/history" element={<InvestigationHistory />} />
          </Routes>
        </Layout>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
