/**
 * Isolated Electron app used only for invisible page loads.
 * Env: BB_SCRAPE_MODE=track|confirm, BB_SCRAPE_URL=https://..., BB_SCRAPE_OUT=/path.json
 */
const { app, BrowserWindow } = require('electron')
const fs = require('fs')
const os = require('os')
const path = require('path')

app.setPath('userData', path.join(os.tmpdir(), `bb-scrape-profile-${process.pid}-${Date.now()}`))

const mode = process.env.BB_SCRAPE_MODE || ''
const url = process.env.BB_SCRAPE_URL || ''
const outPath = process.env.BB_SCRAPE_OUT || ''

function writeResult(payload) {
  if (!outPath) return
  fs.writeFileSync(outPath, JSON.stringify(payload), 'utf8')
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

const STEALTH_INIT_SCRIPT = `
 Object.defineProperty(navigator, 'webdriver', { get: () => false });
 Object.defineProperty(navigator, 'plugins', {
   get: () => [1, 2, 3, 4, 5].map(() => ({ length: 1 })),
 });
 Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] });
 window.chrome = { runtime: {} };
`

function createHiddenWindow() {
  const window = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    x: -20000,
    y: -20000,
    skipTaskbar: true,
    focusable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      backgroundThrottling: false,
      nodeIntegration: false,
      contextIsolation: false,
      sandbox: false
    }
  })
  window.setMenuBarVisibility(false)
  window.webContents.setAudioMuted(true)
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.setUserAgent(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  )

  // Block ad/tracker noise so load finishes and the worker can exit cleanly.
  const ses = window.webContents.session
  ses.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
    const u = details.url
    const block =
      /doubleclick|googlesyndication|google-analytics|facebook\.net|hotjar|scorecardresearch|adsystem|adnxs|pubmatic|rubiconproject|criteo|taboola|outbrain|moatads|adsrvr|bidswitch|prebid|yellowblue|33across|lijit|gumgum|seedtag|everesttech|simpli\.fi|creativecdn|presage|openx|triplelift|media\.net|casalemedia/i.test(
        u
      )
    callback({ cancel: block })
  })

  return window
}

async function collectTrack(targetUrl) {
  const window = createHiddenWindow()
  try {
    await Promise.race([
      window.loadURL(targetUrl, { httpReferrer: 'https://t.17track.net/en' }),
      sleep(15000)
    ])
    await sleep(12000)
    const captured = await window.webContents.executeJavaScript(
      'Array.isArray(window.__bbTrackBodies) ? window.__bbTrackBodies : []'
    )
    return Array.isArray(captured) ? captured : []
  } finally {
    if (!window.isDestroyed()) window.destroy()
  }
}

async function collectConfirm(targetUrl) {
  const window = createHiddenWindow()
  try {
    await Promise.race([window.loadURL(targetUrl), sleep(15000)])
    await sleep(4500)
    return await window.webContents.executeJavaScript(`(() => {
      const meta = {};
      document.querySelectorAll('meta[property], meta[name]').forEach((el) => {
        const key = el.getAttribute('property') || el.getAttribute('name') || '';
        const content = el.getAttribute('content') || '';
        if (key && content) meta[key.toLowerCase()] = content;
      });
      const jsonLd = [];
      document.querySelectorAll('script[type="application/ld+json"]').forEach((script) => {
        try { jsonLd.push(JSON.parse(script.textContent || 'null')); } catch {}
      });
      const candidates = [];
      const itemSelectors = [
        '[data-testid*="item"]','[class*="order-item"]','[class*="line-item"]',
        '[class*="OrderItem"]','.shipment-item','li[class*="item"]'
      ];
      for (const selector of itemSelectors) {
        document.querySelectorAll(selector).forEach((node) => {
          const text = (node.textContent || '').replace(/\\s+/g, ' ').trim();
          if (text.length < 8 || text.length > 400) return;
          const nameEl = node.querySelector('h1,h2,h3,h4,a,[class*="title"],[class*="name"],[class*="product"]');
          const name = (nameEl && nameEl.textContent ? nameEl.textContent : text.split('$')[0] || '').replace(/\\s+/g, ' ').trim();
          if (name.length < 3) return;
          const qtyMatch = text.match(/(?:qty|quantity|x)\\s*[:=]?\\s*(\\d+)/i) || text.match(/\\bx\\s*(\\d+)\\b/i);
          const priceMatch = text.match(/\\$\\s*([\\d,]+\\.?\\d{0,2})/);
          const skuMatch = text.match(/(?:sku|item\\s*#|model)\\s*[:=]?\\s*([A-Z0-9-]{3,})/i);
          candidates.push({
            name: name.slice(0, 160),
            quantity: qtyMatch ? Number(qtyMatch[1]) : 1,
            price: priceMatch ? Number(priceMatch[1].replace(/,/g, '')) : undefined,
            sku: skuMatch && skuMatch[1]
          });
        });
        if (candidates.length) break;
      }
      return {
        title: document.title || '',
        hostname: location.hostname,
        text: (document.body && document.body.innerText ? document.body.innerText : '').replace(/\\s+/g, ' ').trim().slice(0, 120000),
        jsonLd,
        meta,
        candidates
      };
    })()`)
  } finally {
    if (!window.isDestroyed()) window.destroy()
  }
}

app.whenReady().then(async () => {
  const hardStop = setTimeout(() => {
    writeResult({ ok: false, error: 'Scrape worker timed out' })
    app.exit(1)
  }, 35000)

  try {
    if (process.platform === 'darwin' && app.dock) app.dock.hide()
    if (!mode || !url || !/^https?:/i.test(url)) {
      throw new Error('Missing BB_SCRAPE_MODE / BB_SCRAPE_URL')
    }
    const result = mode === 'confirm' ? await collectConfirm(url) : await collectTrack(url)
    writeResult({ ok: true, data: result })
  } catch (error) {
    writeResult({ ok: false, error: error instanceof Error ? error.message : String(error) })
  } finally {
    clearTimeout(hardStop)
    app.exit(0)
  }
})
