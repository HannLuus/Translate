import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { APP_UPDATE_EVENT } from './appVersion'
import { LanguageProvider } from './i18n'
import './index.css'
import { RootRouter } from './landing/RootRouter';

registerSW({
  immediate: true,
  onNeedRefresh() {
    window.dispatchEvent(new CustomEvent(APP_UPDATE_EVENT))
    // Stale precached index.html can reference removed JS chunks → blank screen.
    window.location.reload()
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LanguageProvider>
      <RootRouter />
    </LanguageProvider>
  </StrictMode>,
)
