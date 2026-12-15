// Phase-2 GPU/CDP cross-test for the render corpus.
//
// Renders every fixture doc JSON through the app's real WebGL2 compositor
// (src/editor/engine/gl/gl-composite.ts, exposed as
// window.__corpusRenderGpu by src/editor/engine/gl/corpus-hook.ts) and
// compares the readback against the pure-Node CPU oracle (cpu-render.mjs).
//
// The comparison is per-channel with a small tolerance (default 2/255): GPU
// float math, half-float intermediates and Canvas2D readback can differ from
// the CPU oracle by a couple of LSBs without indicating a compositor bug.
// hard-mix is a discontinuous step; its threshold ties are allowed to flip
// 0<->255 within a bounded fraction of channels (see compare()).
//
// Setup:
//   1. serve the app           npm run dev   (or npm run build + standalone server)
//   2. launch Chromium-family with --remote-debugging-port=9222
//      (headless/software GL needs --use-angle=swiftshader --enable-unsafe-swiftshader;
//       the harness forces localStorage zphoto-gpu=1 and reloads because the app
//       auto-disables GPU compositing on SwiftShader)
//   3. node --import ./scripts/runner.mjs scripts/render-corpus/gpu-cdp.mjs
//
// Usage: [--filter <substring>] [--tolerance <0-255 channel delta>]
// Env:   CORPUS_CDP_URL (default http://127.0.0.1:9222)
//        CORPUS_APP_URL (default http://127.0.0.1:3000)

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { renderDoc } from './cpu-render.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const fixturesDir = path.join(here, 'fixtures')
const CDP = process.env.CORPUS_CDP_URL || 'http://127.0.0.1:9222'
const APP_URL = process.env.CORPUS_APP_URL || 'http://127.0.0.1:3000'

const args = process.argv.slice(2)
let filter = null
let tolerance = Number(process.env.CORPUS_GPU_TOLERANCE ?? 2)
for (let k = 0; k < args.length; k++) {
  if (args[k] === '--filter') filter = args[++k]
  else if (args[k] === '--tolerance') tolerance = Number(args[++k])
  else if (args[k] === '--help' || args[k] === '-h') {
    console.log('usage: node scripts/render-corpus/gpu-cdp.mjs [--filter <substring>] [--tolerance <0-255>]')
    process.exit(0)
  } else {
    console.error('unknown arg: ' + args[k])
    process.exit(2)
  }
}
if (!Number.isInteger(tolerance) || tolerance < 0 || tolerance > 255) {
  console.error('--tolerance must be an integer 0..255')
  process.exit(2)
}

const manifestPath = path.join(fixturesDir, 'manifest.json')
if (!fs.existsSync(manifestPath)) {
  console.error('FAIL: missing ' + manifestPath + ' — run: node scripts/render-corpus/gen-refs.mjs')
  process.exit(1)
}
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
if (!Array.isArray(manifest.fixtures) || manifest.fixtures.length === 0) {
  console.error('FAIL: manifest contains no fixtures')
  process.exit(1)
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function connect() {
  let res
  try {
    res = await fetch(CDP + '/json/new?url=about:blank', { method: 'PUT' })
  } catch (err) {
    console.error('FAIL: could not reach the Chrome DevTools endpoint at ' + CDP)
    console.error('Start a Chromium-family browser with --remote-debugging-port=9222 and serve the app at ' + APP_URL + '.')
    console.error('Headless/software GL example flags: --use-angle=swiftshader --enable-unsafe-swiftshader')
    throw err
  }
  if (!res.ok) throw new Error('CDP /json/new failed: HTTP ' + res.status)
  const target = await res.json()
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })

  let id = 0
  const pending = new Map()
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data)
    if (message.id == null || !pending.has(message.id)) return
    const entry = pending.get(message.id)
    pending.delete(message.id)
    if (message.error) entry.reject(new Error(JSON.stringify(message.error)))
    else entry.resolve(message.result)
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const requestId = ++id
    pending.set(requestId, { resolve, reject })
    ws.send(JSON.stringify({ id: requestId, method, params }))
    setTimeout(() => {
      if (pending.delete(requestId)) reject(new Error('CDP timeout: ' + method))
    }, 60000)
  })
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails.exception?.description
        ?? result.exceptionDetails.text
        ?? JSON.stringify(result.exceptionDetails)
      throw new Error(String(detail).slice(0, 500))
    }
    return result.result.value
  }
  const waitFor = async (expression, label, timeoutMs = 60000) => {
    const started = Date.now()
    while (Date.now() - started < timeoutMs) {
      try {
        if ((await evaluate(expression)) === true) return
      } catch { /* navigation still replacing the execution context */ }
      await sleep(250)
    }
    throw new Error('timed out waiting for ' + label)
  }

  return { target, ws, send, evaluate, waitFor }
}

function compare(cpu, gpu, tolerance, allowStepFlips = false) {
  const { width, height, data } = cpu
  if (!gpu || gpu.width !== width || gpu.height !== height || !Array.isArray(gpu.rgba)) {
    throw new Error('GPU result shape mismatch: expected ' + width + 'x' + height + ' RGBA')
  }
  if (gpu.rgba.length !== data.length) {
    throw new Error('GPU byte length ' + gpu.rgba.length + ' != CPU ' + data.length)
  }
  let maxDelta = 0, over = 0, stepFlips = 0, sumDelta = 0, worst = null
  for (let i = 0; i < data.length; i++) {
    const delta = Math.abs(gpu.rgba[i] - data[i])
    if (delta > 0) {
      sumDelta += delta
      if (delta > maxDelta) {
        maxDelta = delta
        const pixel = Math.floor(i / 4)
        worst = {
          x: pixel % width,
          y: Math.floor(pixel / width),
          channel: 'rgba'[i % 4],
          cpu: data[i],
          gpu: gpu.rgba[i],
        }
      }
      if (delta > tolerance) {
        over++
        // A discontinuous step blend (hard-mix) can resolve to opposite ends
        // of [0,255] when float/half-float intermediates put a channel on the
        // other side of 0.5. Count only full-swing 0<->255 flips; the caller
        // bounds how many are acceptable.
        const a = data[i], b = gpu.rgba[i]
        if ((a === 0 && b === 255) || (a === 255 && b === 0)) stepFlips++
      }
    }
  }
  return { maxDelta, over, stepFlips, sumDelta, worst, total: data.length }
}

const client = await connect()
const { target, ws, send, evaluate, waitFor } = client

let pass = 0, fail = 0, skipped = 0
const failures = []
try {
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.navigate', { url: APP_URL })
  await waitFor("document.readyState === 'complete'", 'initial page load')
  // The app auto-disables GPU compositing on software rasterizers. The corpus
  // exists to exercise the GPU paths, so opt in explicitly and reload.
  await evaluate("localStorage.setItem('zphoto-gpu','1')")
  await send('Page.reload', { ignoreCache: true })
  await waitFor('!!window.__corpusRenderGpu', 'window.__corpusRenderGpu', 120000)

  const gpuInfo = await evaluate(`(() => {
    const info = window.__zphotoEngine?.gpuInfo?.()
    return info ? { supported: info.supported, renderer: info.renderer, software: info.software } : null
  })()`)
  if (gpuInfo) {
    console.log('GPU: ' + (gpuInfo.renderer || '(unknown)') + (gpuInfo.software ? ' [software rasterizer]' : ''))
  }

  for (const fixture of manifest.fixtures) {
    if (filter && !fixture.name.includes(filter)) { skipped++; continue }
    const label = fixture.name.padEnd(26)
    try {
      const docPath = path.join(fixturesDir, fixture.doc)
      if (!fs.existsSync(docPath)) throw new Error('missing doc ' + fixture.doc)
      const doc = JSON.parse(fs.readFileSync(docPath, 'utf8'))

      const cpu = renderDoc(doc)
      const started = process.hrtime.bigint()
      const gpu = await evaluate(`window.__corpusRenderGpu(${JSON.stringify(doc)})`)
      const ms = Number(process.hrtime.bigint() - started) / 1e6

      // hard-mix is a discontinuous step: float/half-float GPU intermediates
      // against the oracle's 8-bit accumulator can resolve threshold ties to
      // opposite ends. Allow only full-swing 0<->255 flips, bounded to 0.5%.
      const stepMode = (doc.layers || []).some(layer => layer.blendMode === 'hard-mix')
      const stats = compare(cpu, gpu, tolerance, stepMode)
      const stepLimit = Math.max(64, Math.floor(stats.total / 200))
      const stepOk = stepMode && stats.over > 0 &&
        stats.over === stats.stepFlips && stats.stepFlips <= stepLimit
      const ok = stats.over === 0 || stepOk
      const summary = 'maxD=' + stats.maxDelta + ' over' + tolerance + '=' + stats.over +
        (stats.stepFlips ? ' stepFlips=' + stats.stepFlips + '/' + stepLimit : '') +
        ' meanD=' + (stats.sumDelta / stats.total).toFixed(4) + ' ' + ms.toFixed(0) + 'ms'
      if (ok) {
        pass++
        console.log('PASS ' + label + ' ' + summary)
      } else {
        fail++
        const w = stats.worst
        const where = w ? ` at (${w.x},${w.y}) ${w.channel} cpu=${w.cpu} gpu=${w.gpu}` : ''
        const why = 'max channel delta ' + stats.maxDelta + ' > tolerance ' + tolerance + where
        console.log('FAIL ' + label + ' ' + why + ' | ' + summary)
        failures.push(fixture.name + ': ' + why)
      }
    } catch (err) {
      fail++
      console.log('FAIL ' + label + ' ERROR: ' + err.message)
      failures.push(fixture.name + ': ' + err.message)
    }
  }
} catch (err) {
  fail++
  console.error('FAIL: ' + err.message)
  failures.push(String(err.message))
} finally {
  try { ws.close() } catch { /* noop */ }
  try { await fetch(CDP + '/json/close/' + target.id) } catch { /* noop */ }
}

console.log('')
console.log('render-corpus GPU: ' + pass + ' passed, ' + fail + ' failed, ' + skipped + ' skipped (filter), tolerance ' + tolerance)
if (failures.length) {
  console.log('failures:')
  for (const failure of failures) console.log('  - ' + failure)
}
process.exitCode = fail > 0 ? 1 : 0
