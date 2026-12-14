// Diagnose toggle rendering at a narrow window: DOM geometry + screenshot.
const CDP = "http://127.0.0.1:9222"
const res = await fetch(CDP + "/json/new?url=about:blank", { method: "PUT" })
const target = await res.json()
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((r, j) => { ws.addEventListener("open", r, { once: true }); ws.addEventListener("error", j, { once: true }) })
let id = 0
const pending = new Map()
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data)
  if (msg.id != null && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id)
    pending.delete(msg.id)
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result)
  }
})
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const i = ++id
  pending.set(i, { resolve, reject })
  ws.send(JSON.stringify({ id: i, method, params }))
  setTimeout(() => { if (pending.delete(i)) reject(new Error("timeout " + method)) }, 25000)
})
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) return { __error: JSON.stringify(r.exceptionDetails).slice(0, 200) }
  return r.result && r.result.value
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
await send("Page.enable")
await send("Runtime.enable")
await send("Emulation.setDeviceMetricsOverride", { width: 900, height: 700, deviceScaleFactor: 1, mobile: false })
await send("Page.navigate", { url: "http://127.0.0.1:3000" })
for (let i = 0; i < 50; i++) { if ((await evaluate("!!window.__zphotoStore")) === true) break; await sleep(400) }
await sleep(1500)
await evaluate("(async () => { const c = document.createElement('canvas'); c.width = 800; c.height = 600; const g = c.getContext('2d'); g.fillStyle = '#3b82f6'; g.fillRect(0, 0, 800, 600); const blob = await new Promise((r) => c.toBlob(r, 'image/png')); const file = new File([blob], 'toggle-diag.png', { type: 'image/png' }); window.dispatchEvent(new CustomEvent('chays:open-file', { detail: [file] })); return true })()")
for (let i = 0; i < 40; i++) { if ((await evaluate("!!window.__zphotoStore.getState().activeDocId")) === true) break; await sleep(500) }
await sleep(1500)
const info = await evaluate("(() => { const sw = Array.from(document.querySelectorAll('[data-slot=switch]')); return sw.map((el) => { const r = el.getBoundingClientRect(); const thumb = el.querySelector('[data-slot=switch-thumb]'); const tr = thumb ? thumb.getBoundingClientRect() : null; const cs = getComputedStyle(el); return { rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }, thumb: tr ? { w: Math.round(tr.width), h: Math.round(tr.height) } : null, bg: cs.backgroundColor, transform: cs.transform, checked: el.getAttribute('aria-checked'), label: (el.closest('div') && el.closest('div').textContent || '').slice(0, 40) } }) })()")
console.log("switches:", JSON.stringify(info, null, 1))
const shot = await send("Page.captureScreenshot", { format: "png" })
const fs = await import('node:fs')
fs.writeFileSync('gui-evidence/toggle-diag-narrow.png', Buffer.from(shot.data, 'base64'))
console.log("screenshot saved")
ws.close()