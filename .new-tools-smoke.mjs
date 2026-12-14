// Runtime smoke test v2 for the 7 new tools (task-8). Uses window.__zphotoEngine.activeDoc for real state.
const CDP = 'http://127.0.0.1:9222'
const res = await fetch(CDP + '/json/new?url=about:blank', { method: 'PUT' })
const target = await res.json()
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((r, j) => { ws.addEventListener('open', r, { once: true }); ws.addEventListener('error', j) })
let id = 0
const pending = new Map()
ws.addEventListener('message', (ev) => {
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
  setTimeout(() => { if (pending.delete(i)) reject(new Error('timeout ' + method)) }, 30000)
})
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) return { __error: JSON.stringify(r.exceptionDetails).slice(0, 300) }
  return r.result && r.result.value
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
await send('Page.enable')
await send('Runtime.enable')
await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false })
await send('Page.navigate', { url: 'http://127.0.0.1:3000' })
for (let i = 0; i < 60; i++) { if ((await evaluate('!!window.__zphotoStore && !!window.__zphotoEngine')) === true) break; await sleep(400) }
await sleep(1500)
const openExpr = '(async () => { const c = document.createElement("canvas"); c.width = 800; c.height = 600; const g = c.getContext("2d"); g.fillStyle = "#3b82f6"; g.fillRect(0, 0, 800, 600); g.fillStyle = "#f59e0b"; g.beginPath(); g.arc(400, 300, 120, 0, 7); g.fill(); const blob = await new Promise((r) => c.toBlob(r, "image/png")); const file = new File([blob], "smoke.png", { type: "image/png" }); window.dispatchEvent(new CustomEvent("chays:open-file", { detail: [file] })); return true })()'
await evaluate(openExpr)
for (let i = 0; i < 40; i++) { if ((await evaluate('!!window.__zphotoEngine.activeDoc')) === true) break; await sleep(500) }
await sleep(1500)
const smokeSrc = `
window.__smoke = {
  doc: () => window.__zphotoEngine.activeDoc,
  store: () => window.__zphotoStore.getState(),
  canvas: (i) => document.querySelectorAll('canvas')[i || 0],
  toClient: (dx, dy) => {
    const d = window.__smoke.doc(); const c = window.__smoke.canvas(0); const r = c.getBoundingClientRect();
    const v = d.view || { panX: 0, panY: 0, zoom: 1 };
    return { x: r.left + v.panX + dx * v.zoom, y: r.top + v.panY + dy * v.zoom };
  },
  pe: (type, x, y) => new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 }),
  async gesture(tool, pts) {
    const s = window.__smoke
    s.store().setTool(tool)
    await new Promise(r => setTimeout(r, 300))
    const c = s.canvas(0)
    const first = s.toClient(pts[0].x, pts[0].y)
    c.dispatchEvent(s.pe('pointerdown', first.x, first.y))
    await new Promise(r => setTimeout(r, 120))
    for (const p of pts.slice(1)) {
      const cl = s.toClient(p.x, p.y)
      c.dispatchEvent(s.pe('pointermove', cl.x, cl.y))
      await new Promise(r => setTimeout(r, 60))
    }
    const last = s.toClient(pts[pts.length - 1].x, pts[pts.length - 1].y)
    c.dispatchEvent(s.pe('pointerup', last.x, last.y))
    await new Promise(r => setTimeout(r, 800))
  },
  hash: (el) => { try { const u = el.toDataURL(); let h = 0; for (let i = 0; i < u.length; i += 97) h = (h * 31 + u.charCodeAt(i)) | 0; return h + ':' + u.length } catch (e) { return 'err' } },
  snap: () => {
    const d = window.__smoke.doc(); const s = window.__smoke.store(); const cs = document.querySelectorAll('canvas');
    return {
      notes: d && d.notes ? d.notes.length : -1,
      layers: d && d.layers ? d.layers.length : -1,
      hist: Array.isArray(s.historyLabels) ? s.historyLabels.length : -1,
      mainHash: window.__smoke.hash(cs[0]),
      overlayHash: window.__smoke.hash(cs[1])
    };
  }
}
`
await evaluate(smokeSrc)
const results = []
const run = async (name, tool, pts, expect) => {
  const before = await evaluate('window.__smoke.snap()')
  const gestureExpr = 'window.__smoke.gesture(' + JSON.stringify(tool) + ',' + JSON.stringify(pts) + ').then(() => null).catch(e => String(e).slice(0, 200))'
  const err = await evaluate(gestureExpr)
  const after = await evaluate('window.__smoke.snap()')
  const d = { notes: after.notes - before.notes, layers: after.layers - before.layers, hist: after.hist - before.hist, mainChanged: after.mainHash !== before.mainHash, overlayChanged: after.overlayHash !== before.overlayHash }
  results.push({ name, error: err || null, delta: d, expect })
  console.log(name, JSON.stringify({ error: err || null, ...d }))
}
await run('note-place', 'note', [{ x: 400, y: 150 }], 'notes+1, overlayChanged')
await run('star', 'star', [{ x: 250, y: 450 }, { x: 350, y: 520 }], 'layers+1')
await run('custom-shape', 'custom-shape', [{ x: 500, y: 450 }, { x: 600, y: 520 }], 'layers+1')
await run('adjustment-brush', 'adjustment-brush', [{ x: 350, y: 300 }, { x: 380, y: 300 }, { x: 410, y: 300 }, { x: 440, y: 300 }], 'mainChanged')
// Point tools need a saved path — create one via the engine API, then exercise add/delete/convert.
const pathSetup = await evaluate(`(() => {
  const made = window.__zphotoEngine.addSavedPaths([{ name: 'Smoke triangle', anchors: [ { x: 200, y: 100, type: 'corner' }, { x: 400, y: 100, type: 'corner' }, { x: 300, y: 250, type: 'corner' } ], closed: true }], 'Smoke Path')
  return made.length
})()`)
console.log('saved path created:', pathSetup)
const anchorsOf = `(() => { const d = window.__zphotoEngine.activeDoc; const p = (d.savedPaths || [])[0]; return p ? p.anchors.length : -1 })()`
const runPath = async (name, tool, pts) => {
  const aBefore = await evaluate(anchorsOf)
  const before = await evaluate('window.__smoke.snap()')
  const gestureExpr = 'window.__smoke.gesture(' + JSON.stringify(tool) + ',' + JSON.stringify(pts) + ').then(() => null).catch(e => String(e).slice(0, 200))'
  const err = await evaluate(gestureExpr)
  const after = await evaluate('window.__smoke.snap()')
  const aAfter = await evaluate(anchorsOf)
  const d = { anchors: aBefore + '->' + aAfter, hist: after.hist - before.hist, mainChanged: after.mainHash !== before.mainHash, overlayChanged: after.overlayHash !== before.overlayHash }
  results.push({ name, error: err || null, delta: d })
  console.log(name, JSON.stringify({ error: err || null, ...d }))
}
await runPath('add-point', 'add-point', [{ x: 300, y: 100 }])
await runPath('delete-point', 'delete-point', [{ x: 200, y: 100 }])
await runPath('convert-point', 'convert-point', [{ x: 400, y: 100 }])
const shot = await send('Page.captureScreenshot', { format: 'png' })
const fs = await import('node:fs')
fs.mkdirSync('gui-evidence', { recursive: true })
fs.writeFileSync('gui-evidence/new-tools-smoke.png', Buffer.from(shot.data, 'base64'))
console.log('SUMMARY', JSON.stringify(results, null, 1))
console.log('screenshot saved')
ws.close()