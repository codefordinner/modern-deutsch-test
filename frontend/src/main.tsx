import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './styles/components.css'
import './styles/import-export.css'
import './styles/features.css'
import './styles/srs-settings.css'
import './styles/multi-category.css'
import './styles/analytics.css'
import './styles/users.css'
import './styles/hub.css'
import './styles/pictures.css'
import './styles/layout.css'
import './styles/telegram-auth.css'
import './styles/pronouns.css'
import './styles/listening.css'
import './styles/onboarding.css'
import './styles/modal.css'
import './styles/mobile.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary'
import { installEnterScrollGuard } from './utils/scrollGuard'

// Mini App initData can be lost if the app initializes before Telegram's SDK.
// The SDK failure is non-fatal: regular browser login remains available.
const sdkScript = document.getElementById('telegram-web-app-sdk') as HTMLScriptElement | null;
if (sdkScript && !window.Telegram?.WebApp && sdkScript.dataset.loaded !== 'true') {
  await Promise.race([
    new Promise<void>((resolve) => {
      sdkScript.addEventListener('load', () => resolve(), { once: true });
      sdkScript.addEventListener('error', () => resolve(), { once: true });
    }),
    new Promise<void>((resolve) => window.setTimeout(resolve, 2500)),
  ]);
}

installEnterScrollGuard()

// Ask the browser not to evict our localStorage (settings, SRS progress) under storage pressure or after
// a long absence. Some browsers grant it silently, some ask or refuse; either way it is best effort.
try {
  void navigator.storage?.persist?.().catch(() => {})
} catch {
  // ignore
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

// Offline support (see public/sw.js). Only in production builds: in dev the worker would serve stale modules.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error) => console.warn('Service worker registration failed:', error))
  })
}
