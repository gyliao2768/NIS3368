import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AppRouter } from './router'
import '../styles/global.css'
import '../styles/community.css'

createRoot(document.getElementById('root')!).render(<StrictMode><AppRouter /></StrictMode>)
