import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

// iPadOS fires a page-level gesture zoom that fights the canvas; the app has
// its own zoom control, so suppress the browser's.
document.addEventListener('gesturestart', e => e.preventDefault())
document.addEventListener('dblclick', e => {
  if ((e.target as HTMLElement)?.closest('.hit')) e.preventDefault()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
