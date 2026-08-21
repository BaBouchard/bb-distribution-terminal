// Runs in the hidden scrape window before page scripts.
;(() => {
  try {
    Object.defineProperty(navigator, 'webdriver', { get: () => false })
  } catch {}
  window.__bbTrackBodies = []
  const push = async (res) => {
    try {
      const url = String(res && res.url ? res.url : '')
      if (!url.includes('/track/restapi')) return
      const clone = res.clone ? res.clone() : res
      const data = await clone.json()
      window.__bbTrackBodies.push(data)
    } catch {}
  }
  const origFetch = window.fetch.bind(window)
  window.fetch = async (...args) => {
    const res = await origFetch(...args)
    void push(res)
    return res
  }
  const OrigXHR = window.XMLHttpRequest
  function WrappedXHR() {
    const xhr = new OrigXHR()
    xhr.addEventListener('load', () => {
      try {
        if (!String(xhr.responseURL || '').includes('/track/restapi')) return
        window.__bbTrackBodies.push(JSON.parse(xhr.responseText))
      } catch {}
    })
    return xhr
  }
  window.XMLHttpRequest = WrappedXHR
})()
