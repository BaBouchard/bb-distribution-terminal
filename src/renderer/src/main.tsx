import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { createWebApi } from './lib/api-web'
import './styles.css'

if (import.meta.env.VITE_WEB) {
  window.api = createWebApi()
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
