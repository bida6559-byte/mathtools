import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import ScannerApp from './ScannerApp.jsx';
import { lockZoom } from '../lib/lockZoom';

lockZoom();

// Chrome/Edge/Android fire this once, often before React mounts: keep it so the
// "Install app" button can show the native install dialog later.
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  window.__gpmInstallPrompt = event;
  window.dispatchEvent(new Event('gpm-installable'));
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ScannerApp />
  </StrictMode>
);
