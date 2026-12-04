import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);

const boot = document.getElementById('boot');
if (boot) {
  requestAnimationFrame(() => {
    setTimeout(() => {
      boot.style.opacity = '0';
      setTimeout(() => boot.remove(), 460);
    }, 60);
  });
}
