import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { configureDatabase, initDatabase, listTrackableOrders } from './database'
import { handleRpc } from './rpc'
import { installInvisibleScrapeBackends } from './install-invisible-scrape'
import { refreshAllTrackableOrders } from './tracking-node'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.BB_TERMINAL_PORT || 3847)
const sseClients = new Set<http.ServerResponse>()

function broadcastBooksUpdated(): void {
  for (const client of sseClients) {
    client.write('data: refresh\n\n')
  }
}

export async function startDevServer(): Promise<void> {
  installInvisibleScrapeBackends()

  const dataDir = path.join(process.cwd(), '.data', 'web-dev')
  configureDatabase({
    userDataDir: dataDir,
    wasmPath: path.join(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm')
  })
  await initDatabase()

  const app = express()
  app.use(express.json({ limit: '2mb' }))

  app.get('/health', (_req, res) => {
    res.json({ ok: true, mode: 'web-dev', dataDir })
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

  app.listen(PORT, () => {
    console.log(`BB Distribution Terminal — web API on http://localhost:${PORT}`)
    console.log(`Dev database: ${dataDir}`)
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
