async function bbScanPage() {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  document.querySelectorAll('details').forEach((node) => {
    node.open = true
  })

  const reveal = [...document.querySelectorAll('button, [role="button"]')]
  let clicks = 0
  for (const button of reveal) {
    if (clicks >= 12) break
    const label = (button.innerText || button.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim()
    if (label.length < 4 || label.length > 42) continue
    if (!/^(show|reveal|view|unhide)\b/i.test(label)) continue
    if (!/code|pin|card|number|gift/i.test(label)) continue
    if (/order|cart|checkout|buy|pay|sign|log/i.test(label)) continue
    button.click()
    clicks += 1
    await wait(220)
  }

  const height = () =>
    Math.max(document.body?.scrollHeight || 0, document.documentElement?.scrollHeight || 0)
  const start = window.scrollY
  let y = 0
  for (let step = 0; step < 40 && y < height() - 10; step += 1) {
    window.scrollTo(0, y)
    await wait(140)
    y += Math.max(520, Math.round(window.innerHeight * 0.85))
  }
  window.scrollTo(0, height())
  await wait(240)
  window.scrollTo(0, start)

  const headings = [...document.querySelectorAll('h1, h2')]
    .map((node) => (node.innerText || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 12)

  const inputs = [...document.querySelectorAll('input, textarea')].flatMap((el) => {
    const value = (el.value || el.getAttribute('value') || '').trim()
    if (!value || value.length > 80) return []
    const id = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null
    const label = [
      id?.innerText,
      el.getAttribute('aria-label'),
      el.getAttribute('placeholder'),
      el.getAttribute('name')
    ]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
    return [{ label, value }]
  })

  const jsonLd = []
  document.querySelectorAll('script[type="application/ld+json"]').forEach((script) => {
    try {
      jsonLd.push(JSON.parse(script.textContent || 'null'))
    } catch {
      // Ignore broken structured data.
    }
  })

  const blocks = []
  document.querySelectorAll('tr, li, article, section').forEach((node) => {
    const text = (node.innerText || '').replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim()
    if (text.length < 12 || text.length > 900) return
    if (!/\$|gift|card|pin|order|qty|quantity|tracking/i.test(text)) return
    blocks.push(text)
  })

  const hidden = []
  document.querySelectorAll('[class*="code" i], [class*="pin" i], [class*="secret" i], [hidden]').forEach((node) => {
    const text = (node.textContent || '').replace(/\s+/g, ' ').trim()
    if (text.length > 6 && text.length < 240) hidden.push(text)
  })

  const text = (document.body?.innerText || '').replace(/\u00a0/g, ' ').slice(0, 120000)

  return {
    url: location.href,
    title: document.title || '',
    hostname: location.hostname.replace(/^www\./, ''),
    headings,
    text,
    hidden: hidden.slice(0, 80),
    inputs: inputs.slice(0, 80),
    jsonLd: jsonLd.slice(0, 12),
    blocks: blocks.slice(0, 80)
  }
}

window.__bbScan = bbScanPage
