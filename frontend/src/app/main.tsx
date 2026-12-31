import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { config as zodConfig } from 'zod';
import { ConfirmProvider } from '../components/ui/confirm';
import { AuthProvider } from '../features/auth/AuthProvider';
import { isConfigured } from '../services/supabase';
import { AppRouter } from './router';
import { ErrorBoundary } from './ErrorBoundary';
import { initMonitoring } from './monitoring';
import { recoverFromStaleChunks } from './staleChunks';
import './styles.css';

// Zod's compiled mode probes `eval`, which the content security policy forbids.
zodConfig({ jitless: true });
initMonitoring();
recoverFromStaleChunks();

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } },
});

function ConfigurationMissing() {
  return (
    <main className="grid min-h-screen place-items-center p-6">
      <div className="bookplate max-w-lg p-8">
        <p className="eyebrow">Configuration needed</p>
        <h1 className="page-title mt-1">The library is not yet connected</h1>
        <p className="mt-3 text-sm text-muted">Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in <code>frontend/.env.local</code>, or run <code>npm run dev:local</code> to use the local development stack.</p>
      </div>
    </main>
  );
}

createRoot(document.getElementById('app')!).render(
  <StrictMode>
    <ErrorBoundary>
      {isConfigured ? (
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <ConfirmProvider>
              <AppRouter />
              <Toaster position="bottom-right" toastOptions={{ style: { background: 'var(--raised)', color: 'var(--text)', border: '1px solid var(--line-strong)' } }} />
            </ConfirmProvider>
          </AuthProvider>
        </QueryClientProvider>
      ) : <ConfigurationMissing />}
    </ErrorBoundary>
  </StrictMode>,
);
