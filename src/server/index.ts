import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import express from 'express'
import { configureDatabase, initDatabase, listTrackableOrders } from './database'
import { handleRpc } from './rpc'
import { installInvisibleScrapeBackends } from './install-invisible-scrape'
import { refreshAllTrackableOrders } from './tracking-node'

const sseClients = new Set<http.ServerResponse>()

function broadcastBooksUpdated(): void {
  for (const client of sseClients) {
    client.write('data: refresh\n\n')
  }
}

export async function startDevServer(): Promise<void> {
  await startWebServer({
    dataDir: path.join(process.cwd(), '.data', 'web-dev'),
    port: Number(process.env.BB_TERMINAL_PORT || 3847)
  })
}

export async function startWebServer(options: {
  dataDir?: string
  port?: number
  staticDir?: string
} = {}): Promise<void> {
  installInvisibleScrapeBackends()

  const dataDir = options.dataDir || process.env.BB_DATA_DIR || path.join(process.cwd(), '.data', 'web')
  const port = options.port || Number(process.env.PORT || process.env.BB_TERMINAL_PORT || 3847)
  configureDatabase({
    userDataDir: dataDir,
    wasmPath: path.join(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm')
  })
  await initDatabase()

  const app = express()
  app.use(express.json({ limit: '2mb' }))

  app.get('/health', (_req, res) => {
    res.json({ ok: true, mode: options.staticDir ? 'web' : 'web-dev', dataDir })
  })

  app.get('/events/books', (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive'
    })
    res.write('data: connected\n\n')
    sseClients.add(res)
    req.on('close', () => sseClients.delete(res))
  })

  app.post('/api/rpc', async (req, res) => {
    const { method, args = [] } = req.body as { method?: string; args?: unknown[] }
    if (!method) {
      res.status(400).json({ ok: false, error: 'Missing RPC method' })
      return
    }
    const result = await handleRpc(method, args, broadcastBooksUpdated)
    if (method === 'orders:openUrl' && result.ok) {
      // Browser opens the URL client-side in web mode.
    }
    res.json(result)
  })

  const staticDir = options.staticDir
  if (staticDir && fs.existsSync(staticDir)) {
    app.use(express.static(staticDir))
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next()
        return
      }
      if (req.path.startsWith('/api') || req.path.startsWith('/events') || req.path === '/health') {
        next()
        return
      }
      if (path.extname(req.path)) {
        next()
        return
      }
      res.sendFile(path.join(staticDir, 'index.html'))
    })
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`BB Distribution Terminal — web on http://0.0.0.0:${port}`)
    console.log(`Database: ${dataDir}`)
  })

  const poll = async (): Promise<void> => {
    if (listTrackableOrders().length === 0) return
    try {
      await refreshAllTrackableOrders()
      broadcastBooksUpdated()
    } catch {
      // Carrier pages fail quietly during local dev.
    }
  }
  setTimeout(() => void poll(), 8000)
  setInterval(() => void poll(), 5 * 60 * 1000)
}
