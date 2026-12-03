import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [react()],
    server: {
      proxy: {
        '/api': {
          target: env.NEXUS_API_TARGET || 'http://127.0.0.1:8000',
          // Preserve Host so Django's login and CSRF checks match the browser's Origin.
          changeOrigin: false,
        },
      },
    },
  }
})
