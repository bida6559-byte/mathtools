import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './index.css'
import App from './App.jsx'
import { startSync } from './lib/syncEngine'
import { lockZoom } from './lib/lockZoom'

lockZoom()

// Load cached event data from IndexedDB and start background sync
// before the first render, so the splash is as short as possible.
startSync()

// Offline caching of the site itself (production builds only).
registerSW({
  immediate: true,
  onRegisteredSW(_url, registration) {
    // Check for a new deploy hourly while the site stays open.
    if (registration) setInterval(() => registration.update(), 60 * 60 * 1000)
  },
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
