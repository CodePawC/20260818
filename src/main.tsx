import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import './index.css';
import { initAuthFetchInterceptor } from './utils/authFetch';

initAuthFetchInterceptor();
(window as any).__MEDTECH_APP_MOUNTED__ = true;
try {
  sessionStorage.removeItem('medtech_boot_retry_at');
  sessionStorage.removeItem('medtech_boot_retry_count');
  const url = new URL(window.location.href);
  if (url.searchParams.has('_boot_r')) {
    url.searchParams.delete('_boot_r');
    window.history.replaceState({}, '', url.toString());
  }
} catch {}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>,
);
