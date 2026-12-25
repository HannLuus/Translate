import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { execSync } from 'node:child_process'
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import type { Connect, Plugin } from 'vite'

const rootDir = path.dirname(fileURLToPath(import.meta.url))
const pkg = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf8')) as { version: string }

function resolveGitSha(): string {
  const fromEnv =
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.VITE_APP_GIT_SHA ||
    process.env.GITHUB_SHA
  if (fromEnv && fromEnv.trim()) return fromEnv.trim().slice(0, 7)
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8', cwd: rootDir }).trim()
  } catch {
    return 'dev'
  }
}

const appGitSha = resolveGitSha()
const appBuildTime = new Date().toISOString()
const pdfjsWasmDir = path.join(rootDir, 'node_modules/pdfjs-dist/wasm')

function pdfjsWasmAssets(): Plugin {
  const serveWasm: Connect.NextHandleFunction = (req, res, next) => {
    const raw = decodeURIComponent((req.url || '').split('?')[0] || '')
    const name = path.basename(raw)
    const file = path.join(pdfjsWasmDir, name)
    if (!name || name !== raw.replace(/^\//, '') || !existsSync(file) || !statSync(file).isFile()) {
      next()
      return
    }
    if (name.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm')
    else if (name.endsWith('.js')) res.setHeader('Content-Type', 'text/javascript')
    createReadStream(file).pipe(res)
  }

  return {
    name: 'pdfjs-wasm-assets',
    configureServer(server) {
      server.middlewares.use('/pdfjs-wasm', serveWasm)
    },
    configurePreviewServer(server) {
      server.middlewares.use('/pdfjs-wasm', serveWasm)
    },
    generateBundle() {
      if (!existsSync(pdfjsWasmDir)) return
      for (const name of readdirSync(pdfjsWasmDir)) {
        const src = path.join(pdfjsWasmDir, name)
        if (!statSync(src).isFile()) continue
        this.emitFile({
          type: 'asset',
          fileName: `pdfjs-wasm/${name}`,
          source: readFileSync(src),
        })
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(pkg.version),
    'import.meta.env.VITE_APP_GIT_SHA': JSON.stringify(appGitSha),
    'import.meta.env.VITE_APP_BUILD_TIME': JSON.stringify(appBuildTime),
  },
  plugins: [
    react(),
    pdfjsWasmAssets(),
    VitePWA({
      registerType: 'prompt',
      manifest: {
        name: 'Burmese–English Interpreter',
        short_name: 'Interpreter',
        description: 'Real-time Burmese to English interpreter with meeting, desktop, mic, and file upload',
        id: '/',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#e2e8f0',
        theme_color: '#4f46e5',
        icons: [
          { src: '/pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/pwa-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Do not precache index.html — it embeds hashed JS names that change every deploy.
        // Serving a stale shell causes a blank page when old /assets/*.js 404.
        globPatterns: ['**/*.{js,css,ico,png,svg,woff2,webmanifest,wasm}'],
        navigateFallback: null,
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.mode === 'navigate',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'pages',
              networkTimeoutSeconds: 5,
              expiration: { maxEntries: 1, maxAgeSeconds: 3600 },
            },
          },
        ],
      },
    }),
  ],
  server: {
    proxy: {
      '/api': { target: 'http://localhost:3001', changeOrigin: true },
      '/functions/v1': {
        target: 'https://translate.lucas-dev-server.tech',
        changeOrigin: true,
      },
    },
  },
})
