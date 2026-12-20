import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

const securityHeaders = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [react()],
    server: {
      headers: securityHeaders,
      proxy: {
        '/api': {
          target: env.NEXUS_API_TARGET || 'http://127.0.0.1:8000',
          // Preserve Host so Django's login and CSRF checks match the browser's Origin.
          changeOrigin: false,
        },
      },
    },
    preview: {
      headers: securityHeaders,
    },
  }
})
