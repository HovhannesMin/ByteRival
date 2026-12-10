import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { byteRivalPwa } from './scripts/pwa-plugin'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const target = `http://127.0.0.1:${env.PORT || 3001}`
  return {
    plugins: [react(), byteRivalPwa()],
    server: {
      host: '0.0.0.0',
      port: Number(env.WEB_PORT || 5173),
      strictPort: true,
      watch: { ignored: ['**/data/**', '**/test-results/**', '**/playwright-report/**'] },
      fs: {
        deny: [
          '.env',
          '.env.*',
          '*.{crt,pem,key}',
          '**/.git/**',
          '**/data/**',
          '**/backups/**',
          '**/.neon',
          '**/*.sqlite*',
          '**/server/**',
          '**/scripts/**',
          '**/*.dump',
          '**/migrations/**',
          '**/tests/**',
          '**/test-results/**',
          '**/playwright-report/**',
          ...(env.DATABASE_PATH ? [env.DATABASE_PATH + '*'] : []),
        ],
      },
      proxy: {
        '/api': {
          target,
          configure(proxy) {
            proxy.on('proxyReq', (outgoing, request) =>
              outgoing.setHeader('x-quiz-client', request.socket.remoteAddress ?? 'unknown'),
            )
          },
        },
        '/media': target,
        '/socket.io': { target, ws: true },
      },
    },
    build: { outDir: 'dist/web' },
  }
})
