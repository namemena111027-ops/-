import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { installCornerMasks, installCornerRings } from './lib/corners'
import './styles/tokens.css'
import './styles/app.css'

// iOS Safari only applies :active press styles when a touch listener exists
document.addEventListener('touchstart', () => {}, { passive: true })

installCornerMasks(document.documentElement)
const updateRings = () => installCornerRings(document.documentElement)
updateRings()
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', updateRings)

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
