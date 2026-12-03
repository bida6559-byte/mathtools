import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import ScannerApp from './ScannerApp.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ScannerApp />
  </StrictMode>
);
