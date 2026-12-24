import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { APP_UPDATE_EVENT } from './appVersion'
import { LanguageProvider } from './i18n'
import './index.css'
import { RootRouter } from './landing/RootRouter';

// A new version is announced with a small bar ("Update now"); the page is NEVER reloaded by itself,
// so a live meeting is never interrupted. One tap on the bar applies the update.
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    window.dispatchEvent(new CustomEvent(APP_UPDATE_EVENT))
  },
  onRegisteredSW(_url, registration) {
    if (!registration) return
    const check = () => { void registration.update().catch(() => {}) }
    setInterval(check, 5 * 60 * 1000)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') check()
    })
  },
})
;(window as unknown as { __applyAppUpdate?: () => void }).__applyAppUpdate = () => { void updateSW(true) }

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LanguageProvider>
      <RootRouter />
    </LanguageProvider>
  </StrictMode>,
)
