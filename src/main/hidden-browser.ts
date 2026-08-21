import { BrowserWindow } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const STEALTH_PRELOAD = `
;(() => {
  try {
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
  } catch {}
  window.__bbTrackBodies = [];
  const push = async (res) => {
    try {
      const url = String(res && res.url ? res.url : '');
      if (!url.includes('/track/restapi')) return;
      const clone = res.clone ? res.clone() : res;
      const data = await clone.json();
      window.__bbTrackBodies.push(data);
    } catch {}
  };
  const origFetch = window.fetch.bind(window);
  window.fetch = async (...args) => {
    const res = await origFetch(...args);
    void push(res);
    return res;
  };
  const OrigXHR = window.XMLHttpRequest;
  function WrappedXHR() {
    const xhr = new OrigXHR();
    xhr.addEventListener('load', () => {
      try {
        if (!String(xhr.responseURL || '').includes('/track/restapi')) return;
        window.__bbTrackBodies.push(JSON.parse(xhr.responseText));
      } catch {}
    });
    return xhr;
  }
  window.XMLHttpRequest = WrappedXHR;
})();
`

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function preloadPath(): string {
  const file = path.join(os.tmpdir(), 'bb-distribution-scrape-preload.cjs')
  fs.writeFileSync(file, STEALTH_PRELOAD, 'utf8')
  return file
}

function createHiddenWindow(): BrowserWindow {
  const window = new BrowserWindow({
    show: false,
    width: 1920,
    height: 1080,
    x: -20000,
    y: -20000,
    skipTaskbar: true,
    focusable: false,
    webPreferences: {
      preload: preloadPath(),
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

  window.webContents.session.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
    const block =
      /doubleclick|googlesyndication|google-analytics|facebook\.net|hotjar|scorecardresearch|adsystem|adnxs|pubmatic|rubiconproject|criteo|taboola|outbrain|moatads|adsrvr|bidswitch|prebid|yellowblue|33across|lijit|gumgum|seedtag|everesttech|simpli\.fi|creativecdn|presage|openx|triplelift|media\.net|casalemedia/i.test(
        details.url
      )
    callback({ cancel: block })
  })

  return window
}

async function withHiddenWindow<T>(run: (window: BrowserWindow) => Promise<T>): Promise<T> {
  const window = createHiddenWindow()
  try {
    return await run(window)
  } finally {
    if (!window.isDestroyed()) window.destroy()
  }
}

/**
 * Loads a 17TRACK batch URL in a never-shown Electron window and returns
 * intercepted /track/restapi JSON bodies.
 */
export async function collectSeventeenTrackRestApi(url: string): Promise<unknown[]> {
  return withHiddenWindow(async (window) => {
    await Promise.race([
      window.loadURL(url, { httpReferrer: 'https://t.17track.net/en' }),
      sleep(15000)
    ])
    await sleep(12000)
    const captured = (await window.webContents.executeJavaScript(
      'Array.isArray(window.__bbTrackBodies) ? window.__bbTrackBodies : []'
    )) as unknown
    return Array.isArray(captured) ? captured : []
  })
}

/**
 * Loads an order confirmation page invisibly and returns DOM extract fields
 * used by the order importer.
 */
export async function extractConfirmationPage(url: string): Promise<{
  title: string
  hostname: string
  text: string
  jsonLd: unknown[]
  meta: Record<string, string>
  candidates: Array<{ name: string; quantity: number; price?: number; sku?: string }>
}> {
  return withHiddenWindow(async (window) => {
    await Promise.race([window.loadURL(url), sleep(15000)])
    await sleep(4500)

    return window.webContents.executeJavaScript(`(() => {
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
        '[data-testid*="item"]',
        '[class*="order-item"]',
        '[class*="line-item"]',
        '[class*="OrderItem"]',
        '.shipment-item',
        'li[class*="item"]'
      ];
      for (const selector of itemSelectors) {
        document.querySelectorAll(selector).forEach((node) => {
          const text = (node.textContent || '').replace(/\\s+/g, ' ').trim();
          if (text.length < 8 || text.length > 400) return;
          const nameEl =
            node.querySelector('h1,h2,h3,h4,a,[class*="title"],[class*="name"],[class*="product"]') ||
            null;
          const name = (nameEl?.textContent || text.split('$')[0] || '').replace(/\\s+/g, ' ').trim();
          if (name.length < 3) return;
          const qtyMatch = text.match(/(?:qty|quantity|x)\\s*[:=]?\\s*(\\d+)/i) || text.match(/\\bx\\s*(\\d+)\\b/i);
          const priceMatch = text.match(/\\$\\s*([\\d,]+\\.?\\d{0,2})/);
          const skuMatch = text.match(/(?:sku|item\\s*#|model)\\s*[:=]?\\s*([A-Z0-9-]{3,})/i);
          candidates.push({
            name: name.slice(0, 160),
            quantity: qtyMatch ? Number(qtyMatch[1]) : 1,
            price: priceMatch ? Number(priceMatch[1].replace(/,/g, '')) : undefined,
            sku: skuMatch?.[1]
          });
        });
        if (candidates.length) break;
      }

      return {
        title: document.title || '',
        hostname: location.hostname,
        text: (document.body?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 120000),
        jsonLd,
        meta,
        candidates
      };
    })()`) as {
      title: string
      hostname: string
      text: string
      jsonLd: unknown[]
      meta: Record<string, string>
      candidates: Array<{ name: string; quantity: number; price?: number; sku?: string }>
    }
  })
}
