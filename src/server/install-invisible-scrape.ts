import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { setConfirmationPageExtractor } from './order-scrape'
import { setSeventeenTrackRestApiCollector } from './tracking-scrape'

const require = createRequire(import.meta.url)
const here = path.dirname(fileURLToPath(import.meta.url))

function electronBinary(): string {
  return require('electron') as string
}

function workerAppDir(): string {
  return path.join(here, 'scrape-worker')
}

async function runWorker(mode: 'track' | 'confirm', url: string): Promise<unknown> {
  const outFile = path.join(
    os.tmpdir(),
    `bb-scrape-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.json`
  )

  return new Promise((resolve, reject) => {
    const child = spawn(electronBinary(), ['.'], {
      cwd: workerAppDir(),
      env: {
        ...process.env,
        ELECTRON_NO_ATTACH_CONSOLE: '1',
        BB_SCRAPE_MODE: mode,
        BB_SCRAPE_URL: url,
        BB_SCRAPE_OUT: outFile
      },
      stdio: 'ignore'
    })

    child.on('error', (error) => {
      fs.rmSync(outFile, { force: true })
      reject(error)
    })

    child.on('close', (code) => {
      try {
        if (!fs.existsSync(outFile)) {
          reject(new Error(`Scrape worker exited with code ${code} and wrote no result`))
          return
        }
        const parsed = JSON.parse(fs.readFileSync(outFile, 'utf8')) as {
          ok?: boolean
          data?: unknown
          error?: string
        }
        fs.rmSync(outFile, { force: true })
        if (parsed.ok) {
          resolve(parsed.data)
          return
        }
        reject(new Error(parsed.error || `Scrape worker exited with code ${code}`))
      } catch (error) {
        fs.rmSync(outFile, { force: true })
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  })
}

/**
 * For the web/dev Node server: route scrapes through a background Electron
 * process with never-shown windows (and Dock hidden on macOS).
 */
export function installInvisibleScrapeBackends(): void {
  setSeventeenTrackRestApiCollector(async (url) => {
    const data = await runWorker('track', url)
    return Array.isArray(data) ? data : []
  })

  setConfirmationPageExtractor(async (url) => {
    return (await runWorker('confirm', url)) as {
      title: string
      hostname: string
      text: string
      jsonLd: unknown[]
      meta: Record<string, string>
      candidates: Array<{ name: string; quantity: number; price?: number; sku?: string }>
    }
  })
}
