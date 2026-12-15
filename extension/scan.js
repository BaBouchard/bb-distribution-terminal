async function bbScanPage() {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const chunks = []
  const seen = new Set()

  function elementsUnder(root, out = []) {
    const list = root.querySelectorAll ? root.querySelectorAll('*') : []
    for (const el of list) {
      out.push(el)
      if (el.shadowRoot) elementsUnder(el.shadowRoot, out)
    }
    return out
  }

  function remember(text) {
    const clean = String(text || '')
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
    if (clean.length < 8 || seen.has(clean)) return
    seen.add(clean)
    chunks.push(clean.slice(0, 20000))
  }

  function labelFor(el) {
    const id = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null
    const parentLabel = el.closest('label')
    return [id?.innerText, parentLabel?.innerText, el.getAttribute('aria-label'), el.getAttribute('placeholder'), el.getAttribute('name'), el.getAttribute('title')]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
  }

  const root = document.body || document.documentElement
  const everything = elementsUnder(document)

  document.querySelectorAll('details').forEach((node) => {
    node.open = true
  })

  function reveal(scope) {
    let clicks = 0
    const buttons = elementsUnder(scope).filter((el) => el.matches?.('button, [role="button"], a'))
    for (const button of buttons) {
      if (clicks >= 24) break
      const label = (button.innerText || button.getAttribute('aria-label') || button.getAttribute('title') || '')
        .replace(/\s+/g, ' ')
        .trim()
      if (!label || label.length > 48) continue
      if (!/reveal|show|view|unhide|eye|code|pin/i.test(label)) continue
      if (/order|cart|checkout|buy|pay|sign|log|print|download|receipt/i.test(label)) continue
      if (!/reveal|show|view|unhide|code|pin|number|card|gift/i.test(label)) continue
      button.click()
      clicks += 1
    }
    return clicks
  }

  reveal(document)
  await wait(250)

  function harvest(node) {
    remember(node?.innerText)
  }

  async function scrollThrough(node) {
    if (!node) return
    const canScroll = node === window ? true : node.scrollHeight > node.clientHeight + 60
    if (!canScroll) return
    const start = node === window ? window.scrollY : node.scrollTop
    const height = node === window ? Math.max(document.body?.scrollHeight || 0, document.documentElement?.scrollHeight || 0) : node.scrollHeight
    const step = Math.max(360, Math.round((node === window ? window.innerHeight : node.clientHeight) * 0.8))
    for (let y = 0; y < height && y < 30000; y += step) {
      if (node === window) window.scrollTo(0, y)
      else node.scrollTop = y
      await wait(80)
      harvest(node === window ? root : node)
    }
    if (node === window) window.scrollTo(0, start)
    else node.scrollTop = start
  }

  for (const el of everything) {
    if (el.shadowRoot) remember(el.shadowRoot.innerText || el.shadowRoot.textContent)
  }
  harvest(root)
  const scrollers = everything.filter((el) => el.scrollHeight > el.clientHeight + 80 && el.clientHeight > 120).slice(0, 4)
  for (const scroller of scrollers.slice(0, 6)) await scrollThrough(scroller)
  await scrollThrough(window)
  await wait(200)
  harvest(root)

  const headings = [...document.querySelectorAll('h1, h2')]
    .map((node) => (node.innerText || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 12)

  const inputs = []
  for (const el of everything) {
    if (!el.matches?.('input, textarea')) continue
    const value = (el.value || el.getAttribute('value') || '').trim()
    if (!value || value.length > 80) continue
    inputs.push({ label: labelFor(el), value })
    const clip = el.getAttribute('data-clipboard-text') || el.getAttribute('data-code') || el.getAttribute('data-pin')
    if (clip && clip !== value) inputs.push({ label: labelFor(el), value: clip.trim() })
  }

  for (const el of everything) {
    for (const name of ['data-clipboard-text', 'data-code', 'data-card-number', 'data-pin', 'data-card']) {
      const value = el.getAttribute?.(name)
      if (value && value.trim()) inputs.push({ label: name, value: value.trim() })
    }
  }

  const blocks = []
  for (const el of everything) {
    if (!el.matches?.('tr, li, article, [class*="card" i], [class*="code" i], [class*="pin" i]')) continue
    const text = (el.innerText || el.textContent || '').replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim()
    if (text.length < 8 || text.length > 700) continue
    if (!/\d{4}|\$|pin|code|gift/i.test(text)) continue
    blocks.push(text)
  }

  return {
    url: location.href,
    title: document.title || '',
    hostname: location.hostname.replace(/^www\./, ''),
    headings,
    text: chunks.join('\n\n').slice(0, 160000),
    hidden: [],
    inputs: inputs.slice(0, 200),
    jsonLd: [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((script) => {
      try {
        return [JSON.parse(script.textContent || 'null')]
      } catch {
        return []
      }
    }).slice(0, 12),
    blocks: blocks.slice(0, 120)
  }
}

window.__bbScan = bbScanPage
