import { createRoot } from 'react-dom/client';
import App from './App';

createRoot(document.getElementById('root')!).render(<App />);

const boot = document.getElementById('boot');
if (boot) {
  requestAnimationFrame(() => {
    setTimeout(() => {
      boot.style.opacity = '0';
      setTimeout(() => boot.remove(), 460);
    }, 60);
  });
}
