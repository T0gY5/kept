import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    allowedHosts: ['host.docker.internal'],
    headers: {
      'Content-Security-Policy':
        "default-src 'self' http: https: ws: wss: data: blob: 'unsafe-inline' 'unsafe-eval'; frame-ancestors 'none';",
      'X-Content-Type-Options': 'nosniff',
    },
  },
})