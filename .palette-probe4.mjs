const CDP = 'http://127.0.0.1:9222'
// close stale tabs first
const all = await (await fetch(CDP + '/json')).json()
for (const t of all) { if (t.type === 'page' && t.url.includes('127.0.0.1:3000')) { try { await fetch(CDP + '/json/close/' + t.id) } catch {} } }
const res = await fetch(CDP + '/json/new?url=about:blank', { method: 'PUT' })
const target = await res.json()
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((r, j) => { ws.addEventListener('open', r, { once: true }); ws.addEventListener('error', j) })
let id = 0; const pending = new Map()
ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id != null && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result) } })
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id: i, method, params })) })
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'EXC: ' + JSON.stringify(r.exceptionDetails).slice(0, 200); return r.result.value }
const sleep = ms => new Promise(r => setTimeout(r, ms))
await send('Page.enable'); await send('Runtime.enable')
await send('Page.navigate', { url: 'http://127.0.0.1:3000' })
for (let i = 0; i < 60; i++) { if ((await ev('!!window.__zphotoStore')) === true) break; await sleep(400) }
await sleep(1500)
await ev(`(async () => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#336699'; g.fillRect(0, 0, 400, 300); const blob = await new Promise((r) => c.toBlob(r, 'image/png')); const file = new File([blob], 'd.png', { type: 'image/png' }); window.dispatchEvent(new CustomEvent('chays:open-file', { detail: [file] })); return true })()`)
for (let i = 0; i < 30; i++) { if ((await ev('!!window.__zphotoEngine.activeDoc')) === true) break; await sleep(500) }
await sleep(800)
await ev(`(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', code: 'KeyP', ctrlKey: true, altKey: true, shiftKey: true, bubbles: true })); return true })()`)
await sleep(500)
console.log('items open:', await ev(`document.querySelectorAll('[role=dialog] [role=menuitem]').length`))
console.log('type layer:', await ev(`(() => { const inp = document.querySelector('[role=dialog] input'); if (!inp) return 'no input'; inp.focus(); const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; setter.call(inp, 'layer'); inp.dispatchEvent(new Event('input', { bubbles: true })); return 'sent' })()`))
await sleep(600)
console.log('input value after:', await ev(`document.querySelector('[role=dialog] input')?.value`))
console.log('items after filter:', await ev(`document.querySelectorAll('[role=dialog] [role=menuitem]').length`))
console.log('labels:', await ev(`JSON.stringify(Array.from(document.querySelectorAll('[role=dialog] [role=menuitem]')).slice(0, 10).map(x => x.textContent.trim().slice(0, 35)))`))
ws.close()