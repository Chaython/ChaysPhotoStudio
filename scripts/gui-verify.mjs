#!/usr/bin/env node
// Real-GUI verification harness for the workspace/tool anchoring objective.
// Prerequisites: app on http://127.0.0.1:3000 AND headless Edge CDP on port 9222
//   msedge --headless=new --no-sandbox --disable-gpu --remote-debugging-port=9222 --user-data-dir=<repo>\.edge-profile
// Usage: node scripts/gui-verify.mjs [outdir]
// Every interaction goes through the real UI (store actions, DOM events, CDP
// pointer input) — nothing is stubbed. Produces PNGs + report.json in outdir.
import fs from "node:fs"
import path from "node:path"

const APP = process.env.GUI_APP_URL || "http://127.0.0.1:3000"
const CDP_HTTP = process.env.GUI_CDP_URL || "http://127.0.0.1:9222"
const OUT = path.resolve(process.argv[2] || "gui-evidence")
const PRESETS = ["classic", "photoshop", "illustrator", "gimp", "fireworks", "paint"]

fs.mkdirSync(OUT, { recursive: true })

class Cdp {
  constructor(ws) {
    this.ws = ws
    this.id = 0
    this.pending = new Map()
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.id != null && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) reject(new Error(JSON.stringify(msg.error)))
        else resolve(msg.result)
      }
    })
  }
  send(method, params = {}) {
    const id = ++this.id
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
      setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error("CDP timeout: " + method))
      }, 30000)
    })
  }
}

async function openCdpPage() {
  let target
  try {
    const res = await fetch(CDP_HTTP + "/json/new?url=about:blank", { method: "PUT" })
    target = await res.json()
  } catch {
    const res = await fetch(CDP_HTTP + "/json/new?url=about:blank")
    target = await res.json()
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true })
    ws.addEventListener("error", reject, { once: true })
  })
  return new Cdp(ws)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function evaluate(cdp, expression) {
  const res = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })
  if (res.exceptionDetails) throw new Error("page evaluate failed: " + JSON.stringify(res.exceptionDetails).slice(0, 400))
  return res.result && res.result.value
}

async function shoot(cdp, name) {
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png" })
  const file = path.join(OUT, name + ".png")
  fs.writeFileSync(file, Buffer.from(data, "base64"))
  console.log("shot: " + file)
}

async function waitFor(cdp, expression, timeoutMs = 25000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try { if (await evaluate(cdp, expression)) return true } catch { /* navigating */ }
    await sleep(400)
  }
  throw new Error("timeout waiting for: " + expression)
}

const APP_READY = "!!window.__zphotoStore && !!document.querySelector('.h-screen')"

// Page-side helpers installed once; keep later evaluates short and quote-free.
const INSTALL_HELPERS = `(() => {
  const store = () => window.__zphotoStore.getState()
  const byPanel = (id) => Array.from(document.querySelectorAll('[data-floating-panel]')).find((el) => el.getAttribute('data-floating-panel') === id)
  window.__gv = {
    store,
    byPanel,
    rectOf: (id) => { const r = store().panels.floating[id]; return r ? { x: r.x, y: r.y, w: r.w, h: r.h } : null },
    centerOf: (selector) => { const el = document.querySelector(selector); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } },
    menu: () => { const m = document.querySelector('[role=menu]'); return m ? { open: true, items: m.querySelectorAll('[role=menuitem]').length } : { open: false, items: 0 } },
  }
  return true
})()`

// Draw a recognizable test image and open it through the app's real file-open
// event path (the same bridge Electron/Tauri file associations use).
const OPEN_TEST_DOC = `(async () => {
  const c = document.createElement('canvas'); c.width = 800; c.height = 600
  const g = c.getContext('2d')
  const grad = g.createLinearGradient(0, 0, 800, 600)
  grad.addColorStop(0, '#3b82f6'); grad.addColorStop(1, '#f97316')
  g.fillStyle = grad; g.fillRect(0, 0, 800, 600)
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(400, 300, 120, 0, Math.PI * 2); g.fill()
  g.fillStyle = '#111827'; g.font = 'bold 40px sans-serif'; g.textAlign = 'center'
  g.fillText('TEST DOC', 400, 315)
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'))
  const file = new File([blob], 'gui-verify-test.png', { type: 'image/png' })
  window.dispatchEvent(new CustomEvent('chays:open-file', { detail: [file] }))
  return true
})()`

const DOC_OPEN = "!!window.__zphotoStore.getState().activeDocId"
async function dragMouse(cdp, from, to, steps = 6) {
  await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: from.x, y: from.y, button: "left", clickCount: 1 })
  for (let i = 1; i <= steps; i++) {
    const x = from.x + ((to.x - from.x) * i) / steps
    const y = from.y + ((to.y - from.y) * i) / steps
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "left", buttons: 1 })
    await sleep(30)
  }
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: to.x, y: to.y, button: "left" })
}

async function main() {
  const cdp = await openCdpPage()
  await cdp.send("Page.enable")
  await cdp.send("Runtime.enable")
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
  const report = { app: APP, scenarios: [], assertions: [] }
  const assert = (name, ok, detail = "") => {
    report.assertions.push({ name, ok: !!ok, detail })
    console.log((ok ? "PASS" : "FAIL") + " - " + name + (detail ? " :: " + detail : ""))
  }
  await cdp.send("Page.navigate", { url: APP })
  await waitFor(cdp, APP_READY)
  await sleep(1500)
  await evaluate(cdp, INSTALL_HELPERS)

  for (const preset of PRESETS) {
    await evaluate(cdp, `window.__gv.store().setWorkspacePreset(${JSON.stringify(preset)})`)
    await sleep(1200)
    await shoot(cdp, `home-${preset}`)
    const rail = await evaluate(cdp, `(() => {
      const s = window.__gv.store()
      return {
        preset: s.workspacePreset,
        toolsModule: !!document.querySelector('[data-native-module]'),
        toolsFloating: !!s.panels.floating['tools'],
        toolsDocked: s.panels.dockSide['tools'] ?? null,
        ribbon: !!document.querySelector('[data-workspace-ribbon]'),
      }
    })()`)
    report.scenarios.push({ kind: "home", preset, ...rail })
    assert(`home-${preset}: workspace applied`, rail.preset === preset)

    if (!await evaluate(cdp, DOC_OPEN)) {
      await evaluate(cdp, OPEN_TEST_DOC)
      await waitFor(cdp, DOC_OPEN)
      await sleep(1500)
    }
    await shoot(cdp, `doc-${preset}`)
    const docState = await evaluate(cdp, `(() => ({
      doc: !!window.__gv.store().activeDocId,
      canvas: !!document.querySelector('canvas'),
      workspace: !!document.querySelector('[data-workspace]'),
    }))()`)
    report.scenarios.push({ kind: "doc", preset, ...docState })
    assert(`doc-${preset}: document open on canvas`, docState.doc && docState.canvas)
  }

  // ---- floating window + pin behaviour (classic workspace) ----
  await evaluate(cdp, `window.__gv.store().setWorkspacePreset('classic')`)
  await sleep(800)
  await evaluate(cdp, `window.__gv.store().floatPanel('layers', { x: 500, y: 220, w: 300, h: 420 })`)
  await sleep(800)
  await shoot(cdp, "floated-layers")
  const floatState = await evaluate(cdp, `(() => {
    const el = window.__gv.byPanel('layers')
    const buttons = el ? Array.from(el.querySelectorAll('button[aria-label]')) : []
    const pin = buttons.find((b) => /Pin/.test(b.getAttribute('aria-label') || ''))
    return {
      exists: !!el,
      pinButton: !!pin,
      pinned: window.__gv.store().pinnedPanels.includes('layers'),
    }
  })()`)
  report.scenarios.push({ kind: "floated", ...floatState })
  assert("floated: window exists with pin button", floatState.exists && floatState.pinButton && !floatState.pinned)

  // Pin, then attempt a real pointer drag — the rect must not change.
  await evaluate(cdp, `window.__gv.store().togglePanelPinned('layers')`)
  await sleep(500)
  const before = await evaluate(cdp, `window.__gv.rectOf('layers')`)
  const titlePos = await evaluate(cdp, `(() => {
    const el = window.__gv.byPanel('layers')
    const bar = el && el.querySelector('.panel-window-titlebar')
    if (!bar) return null
    const r = bar.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })()`)
  if (titlePos) await dragMouse(cdp, titlePos, { x: titlePos.x - 180, y: titlePos.y - 72 })
  await sleep(500)
  const after = await evaluate(cdp, `window.__gv.rectOf('layers')`)
  await shoot(cdp, "pinned-layers")
  assert("pinned: drag attempt leaves window in place", !!before && !!after && before.x === after.x && before.y === after.y, JSON.stringify({ before, after }))
  const pinVisual = await evaluate(cdp, `(() => {
    const el = window.__gv.byPanel('layers')
    const unpin = el && el.querySelector('button[aria-label^=Unpin]')
    return { dataPinned: !!el && el.getAttribute('data-pinned') === '1', ariaPressed: unpin ? unpin.getAttribute('aria-pressed') : null }
  })()`)
  assert("pinned: visual + aria state", pinVisual.dataPinned && pinVisual.ariaPressed === "true")

  // Unpin restores dragging.
  await evaluate(cdp, `window.__gv.store().togglePanelPinned('layers')`)
  await sleep(400)
  if (titlePos) await dragMouse(cdp, titlePos, { x: titlePos.x + 120, y: titlePos.y + 50 }, 5)
  await sleep(500)
  const afterUnpin = await evaluate(cdp, `window.__gv.rectOf('layers')`)
  assert("unpinned: drag moves window again", !!after && !!afterUnpin && (after.x !== afterUnpin.x || after.y !== afterUnpin.y), JSON.stringify({ after, afterUnpin }))

  // ---- workspace locking ----
  await evaluate(cdp, `(() => { const s = window.__gv.store(); s.setWorkspaceLayoutLock('panels', true); s.setWorkspaceLayoutLock('tools', true); return true })()`)
  await sleep(500)
  const lockProbe = await evaluate(cdp, `(() => {
    const s = window.__gv.store()
    s.floatPanel('color', { x: 100, y: 100, w: 260, h: 380 })
    const after = !!window.__gv.store().panels.floating['color']
    return { floatBlocked: !after }
  })()`)
  await shoot(cdp, "locked-workspace")
  report.scenarios.push({ kind: "locked", ...lockProbe })
  assert("locked: floatPanel rejected while panels locked", lockProbe.floatBlocked)
  const lockBadge = await evaluate(cdp, `(() => {
    const btn = Array.from(document.querySelectorAll('button[aria-label]')).find((b) => (b.getAttribute('aria-label') || '').includes('Workspace template'))
    return { found: !!btn, locked: !!btn && (btn.getAttribute('aria-label') || '').includes('locked') }
  })()`)
  assert("locked: workspace selector shows lock badge", lockBadge.found && lockBadge.locked)
  await evaluate(cdp, `(() => { const s = window.__gv.store(); s.setWorkspaceLayoutLock('panels', false); s.setWorkspaceLayoutLock('tools', false); return true })()`)
  await sleep(300)

  // ---- context menus: canvas right-click with a NON-move tool ----
  // Dock the floating window out of the way first: it can sit exactly over the
  // canvas centre and swallow the right-click.
  await evaluate(cdp, `window.__gv.store().dockPanel('layers')`)
  await sleep(600)
  await evaluate(cdp, `window.__gv.store().setTool('brush')`)
  await sleep(400)
  // Hidden (md:hidden / collapsed) subtrees also contain canvases with 0x0 rects
  // at the origin — pick the largest VISIBLE canvas instead.
  const canvasPos = await evaluate(cdp, `(() => {
    const candidates = Array.from(document.querySelectorAll('[data-workspace] canvas'))
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter((c) => c.r.width > 50 && c.r.height > 50)
    if (!candidates.length) return null
    candidates.sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height)
    const r = candidates[0].r
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })()`)
  if (canvasPos) {
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: canvasPos.x, y: canvasPos.y, button: "right", clickCount: 1 })
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: canvasPos.x, y: canvasPos.y, button: "right" })
  }
  await sleep(700)
  const menuState = await evaluate(cdp, `window.__gv.menu()`)
  // Diagnostics when the menu did not open (helps future debugging).
  if (!menuState.open) {
    const diag = await evaluate(cdp, `(() => {
      const s = window.__gv.store()
      const doc = window.__zphotoEngine.activeDoc
      return {
        canvasPos: window.__gv.centerOf('[data-workspace] canvas'),
        activeLayerId: doc ? doc.activeLayerId : null,
        activeTool: s.activeTool,
        hasDoc: !!s.activeDocId,
        workspaceEl: !!document.querySelector('[data-workspace]'),
        elementAtPoint: (() => {
          const p = window.__gv.centerOf('[data-workspace] canvas')
          if (!p) return null
          const el = document.elementFromPoint(p.x, p.y)
          return el ? el.tagName + '.' + String(el.className).slice(0, 60) : null
        })(),
      }
    })()`)
    console.log("CTX MENU DIAG:", JSON.stringify(diag))
  }
  await shoot(cdp, "canvas-context-menu-brush-tool")
  report.scenarios.push({ kind: "context-menu", tool: "brush", ...menuState })
  assert("context menu: opens with non-move tool", menuState.open && menuState.items > 3)
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 })
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 })
  await sleep(400)

  const failed = report.assertions.filter((a) => !a.ok)
  fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(report, null, 2))
  console.log("")
  console.log(`${report.assertions.length - failed.length}/${report.assertions.length} assertions passed; report: ${path.join(OUT, "report.json")}`)
  if (failed.length) {
    console.log("FAILED: " + failed.map((f) => f.name).join(", "))
    process.exitCode = 1
  }
  cdp.ws.close()
}

main().catch((err) => {
  console.error("GUI VERIFY FAILED:", err)
  process.exit(1)
})