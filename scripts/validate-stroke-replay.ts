// Headless regression test for stroke-replay parity (docs/PARITY-EDGE-CASES.md §6).
//
// Covers:
//   * lazy-brush / pulled-string smoothing is re-simulated during replay, so the
//     replayed dab sequence matches the live stroke deterministically on a synthetic
//     point set;
//   * airbrush dwell stamping repeats during replay, driven by the recorded per-point
//     timestamps (~50 ms cadence).
//
// Runs on Node with no Canvas2D: document.createElement is stubbed and engine.dab is
// intercepted so we can assert on dab (x, y) positions without drawing.
import assert from 'node:assert/strict'
import { engine } from '../src/editor/engine/engine'
import { brushTool, replayLastStroke, injectRecordedStrokeForTesting } from '../src/editor/tools/brush'
import { useEditorStore } from '../src/editor/store'
import type { PointerInfo } from '../src/editor/types'

// ---------------------------------------------------------------- fake canvas
class FakeCanvas {
  width = 0
  height = 0
  _buffer: Uint8ClampedArray | null = null
  getContext() {
    return new Fake2D(this)
  }
}
class Fake2D {
  globalAlpha = 1
  globalCompositeOperation = 'source-over'
  imageSmoothingEnabled = true
  c: FakeCanvas
  constructor(c: FakeCanvas) { this.c = c }
  getContextAttributes() { return { colorType: 'unorm8', colorSpace: 'srgb' } as any }
  save() {} restore() {}
  beginPath() {} fill() {} stroke() {}
  createImageData(w: number, h: number) { return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h } }
  buffer(): Uint8ClampedArray {
    if (!this.c._buffer) this.c._buffer = new Uint8ClampedArray(this.c.width * this.c.height * 4)
    return this.c._buffer
  }
  getImageData(x: number, y: number, w: number, h: number) {
    const buf = this.buffer()
    const out = new Uint8ClampedArray(w * h * 4)
    for (let yy = 0; yy < h; yy++) {
      for (let xx = 0; xx < w; xx++) {
        const si = ((Math.floor(y + yy) * this.c.width) + Math.floor(x + xx)) * 4
        const di = ((yy * w) + xx) * 4
        out[di] = buf[si]; out[di + 1] = buf[si + 1]; out[di + 2] = buf[si + 2]; out[di + 3] = buf[si + 3]
      }
    }
    return { data: out, width: w, height: h }
  }
  putImageData(image: ImageData, x: number, y: number = 0) {
    const buf = this.buffer()
    for (let i = 0; i < image.data.length; i += 4) {
      const xx = Math.floor((i / 4) % image.width) + Math.floor(x)
      const yy = Math.floor(Math.floor(i / 4) / image.width) + Math.floor(y)
      const di = ((yy * this.c.width) + xx) * 4
      buf[di] = image.data[i]; buf[di + 1] = image.data[i + 1]; buf[di + 2] = image.data[i + 2]; buf[di + 3] = image.data[i + 3]
    }
  }
  drawImage(img: any, ...args: number[]) {
    let sx = 0, sy = 0, sw = img.width, sh = img.height, dx = 0, dy = 0, dw = sw, dh = sh
    if (args.length === 3) { dx = args[0]; dy = args[1] }
    else if (args.length === 9) { sx = args[0]; sy = args[1]; sw = args[2]; sh = args[3]; dx = args[4]; dy = args[5]; dw = args[6]; dh = args[7] }
    const src = img._buffer || new Uint8ClampedArray(img.width * img.height * 4)
    const dst = this.buffer()
    for (let yy = 0; yy < dh; yy++) {
      const syy = sy + (yy / dh) * sh
      for (let xx = 0; xx < dw; xx++) {
        const sxx = sx + (xx / dw) * sw
        const si = ((Math.floor(syy) * img.width) + Math.floor(sxx)) * 4
        const di = (((Math.floor(dy + yy) * this.c.width) + Math.floor(dx + xx)) * 4)
        dst[di] = src[si]; dst[di + 1] = src[si + 1]; dst[di + 2] = src[si + 2]; dst[di + 3] = src[si + 3]
      }
    }
  }
  createPattern() { return null }
  measureText() { return { width: 0 } as any }
  setTransform() {} resetTransform() {} rotate() {} scale() {} translate() {}
  transform() {}
  fillRect() {} strokeRect() {} clearRect() {}
  clip() {} isPointInPath() { return false }
  createLinearGradient() { return { addColorStop() {} } as any }
  createRadialGradient() { return { addColorStop() {} } as any }
  toDataURL() { return '' }
}

Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: { createElement: () => new FakeCanvas() },
})

// ---------------------------------------------------------------- intercept dab
type DabCall = { x: number; y: number; flow: number; radius: number }
let dabCalls: DabCall[] = []
engine.dab = ((x: number, y: number, _draw: any, flow: number, radius: number) => {
  dabCalls.push({ x, y, flow: flow ?? 1, radius: radius ?? 64 })
}) as any

function captureDabs() { const out = [...dabCalls]; dabCalls = []; return out }

function p(docX: number, docY: number, pressure = 1): PointerInfo {
  return {
    docX, docY, rawX: docX, rawY: docY,
    shift: false, alt: false, ctrl: false, meta: false,
    pressure, tiltX: 0, tiltY: 0, twist: 0, button: 0,
    pointerType: 'mouse', isStart: false, isEnd: false,
  } as any
}

function setBrush(opts: Record<string, any>) {
  const defaults: Record<string, any> = {
    size: 40, hardness: 80, opacity: 100, flow: 100, spacing: 15,
    smoothing: 60, smoothingMode: 'lazy', airbrush: false,
    dynamics: 'off', transfer: false, wetEdges: false, buildUp: false,
    scatter: 0, count: 1, jitter: 0, roundness: 100, angle: 0,
    angleFollow: false, twistAngle: false, tiltAngle: false, tiltRoundness: false,
    pose: 'off', pressureFlow: false, pressureOpacity: false, pressureSize: false,
    textureEnabled: false, dualBrush: false,
  }
  for (const [k, v] of Object.entries({ ...defaults, ...opts })) {
    useEditorStore.getState().setToolOption('brush', k, v)
  }
}

// ---------------------------------------------------------------- fixture doc
function buildDoc() {
  const canvas = new FakeCanvas()
  canvas.width = 512; canvas.height = 512
  const layer: any = {
    id: 'l1', name: 'Layer 1', kind: 'raster', visible: true, opacity: 100,
    blendMode: 'normal', locked: false, clipped: false, canvas, offsetX: 0, offsetY: 0,
    transform: { x: 0, y: 0, flipX: false, flipY: false, quad: [{x:0,y:0},{x:512,y:0},{x:512,y:512},{x:0,y:512}] },
    text: { x: 0, y: 0, content: '', fontFamily: 'sans-serif', fontSize: 12, align: 'left' },
    shape: { x: 0, y: 0, shape: 'rect', size: { w: 0, h: 0 }, pathAnchors: [] },
    maskEnabled: false, vectorMask: null, adjustment: null, smartFilters: [], blendIf: null, fx: null,
    _v: 1, _mv: 1,
  }
  const doc: any = {
    id: 'doc1', name: 'Test', width: 512, height: 512, activeLayerId: 'l1', selectedLayerIds: ['l1'],
    layers: [layer], guides: [], savedChannels: [], colorSamplers: [],
    frames: [], artboards: [], activeArtboardId: null,
    history: { states: [], index: -1 },
    _stroke: null, _strokeLayerId: null, _strokeErase: false, _strokeOpacity: 1,
    _strokeBlendMode: 'normal', _strokeBbox: null, _strokeV: 0, dirty: false,
    channelTarget: 'composite', channelEditingTarget: null,
  }
  engine.docs.push(doc)
  engine.setActiveDocument(doc.id)
  return { doc, layer }
}

// ---------------------------------------------------------------- live stroke
function paintLive(points: { x: number; y: number }[], opts: Record<string, any>): DabCall[] {
  setBrush(opts)
  const first = points[0]
  brushTool.onPointerDown!(p(first.x, first.y))
  for (let i = 1; i < points.length; i++) brushTool.onPointerMove!(p(points[i].x, points[i].y))
  brushTool.onPointerUp!(p(0, 0))
  return captureDabs()
}

function recorded(points: { x: number; y: number }[], ts: number[], airbrush: boolean, smoothing = 60, smoothingMode: string = 'lazy') {
  return {
    docId: 'doc1', layerId: 'l1', kind: 'brush' as 'brush',
    opts: { size: 40, hardness: 80, opacity: 100, flow: 100, spacing: 15, smoothing, smoothingMode, airbrush },
    strokeOpacity: 100, strokeBlend: 'normal', strokeColor: null,
    points: points.map((pt, i) => ({ x: pt.x, y: pt.y, pressure: 1, pen: false, t: ts[i] })),
  }
}

// ---------------------------------------------------------------- tests
let failures = 0
function check(name: string, fn: () => void) {
  try { fn(); console.log('PASS ' + name) }
  catch (e) { failures++; console.log('FAIL ' + name + ': ' + (e as Error).message) }
}

// Test 1 — lazy-brush smoothing: live == replay deterministically.
{
  const { doc } = buildDoc()
  const points = [ {x:0,y:0}, {x:40,y:0}, {x:40,y:40}, {x:0,y:40} ]
  const live = paintLive(points, { smoothing: 60, smoothingMode: 'lazy', airbrush: false })
  const rec = recorded(points, [0, 10, 20, 30], false)
  injectRecordedStrokeForTesting(rec)
  const doc2: any = { ...doc, layers: [{ ...doc.layers[0], canvas: new FakeCanvas() }] }
  doc2.layers[0].canvas.width = 512; doc2.layers[0].canvas.height = 512
  engine.docs.push(doc2)
  engine.setActiveDocument(doc2.id)
  replayLastStroke()
  const replay = captureDabs()
  check('lazy smoothing: replay dab count matches live', () => {
    assert.equal(replay.length, live.length, 'replay ' + replay.length + ' vs live ' + live.length)
  })
  check('lazy smoothing: replay positions match live', () => {
    assert.equal(replay.length, live.length)
    for (let i = 0; i < live.length; i++) {
      assert.ok(Math.abs(replay[i].x - live[i].x) < 1e-4, 'x at ' + i)
      assert.ok(Math.abs(replay[i].y - live[i].y) < 1e-4, 'y at ' + i)
    }
  })
}

// Test 2 — pulled-string smoothing: live == replay deterministically.
{
  const points = [ {x:0,y:0}, {x:40,y:0}, {x:80,y:0} ]
  const live = paintLive(points, { smoothing: 50, smoothingMode: 'pulled-string', airbrush: false })
  const rec = recorded(points, [0, 10, 20], false, 50, 'pulled-string')
  injectRecordedStrokeForTesting(rec)
  replayLastStroke()
  const replay = captureDabs()
  check('pulled-string: replay dab count matches live', () => {
    assert.equal(replay.length, live.length, 'replay ' + replay.length + ' vs live ' + live.length)
  })
  check('pulled-string: replay positions match live', () => {
    assert.equal(replay.length, live.length)
    for (let i = 0; i < live.length; i++) {
      assert.ok(Math.abs(replay[i].x - live[i].x) < 1e-4, 'x at ' + i)
      assert.ok(Math.abs(replay[i].y - live[i].y) < 1e-4, 'y at ' + i)
    }
  })
}

// Test 3 — airbrush dwell repeats during replay from recorded timestamps.
{
  const pos = { x: 100, y: 100 }
  const pts = [pos, pos, pos, pos]
  const ts = [0, 50, 100, 150]
  const rec = recorded(pts, ts, true)
  injectRecordedStrokeForTesting(rec)
  replayLastStroke()
  const replay = captureDabs()
  const atPos = replay.filter(d => Math.abs(d.x - pos.x) < 0.5 && Math.abs(d.y - pos.y) < 0.5)
  check('airbrush dwell: replay repeats stamps (4 total, 3 at dwell flow)', () => {
    assert.equal(atPos.length, 4, 'expected 4 stamps at ' + pos.x + ',' + pos.y + ', got ' + atPos.length)
    const dwellFlow = atPos.filter(d => Math.abs(d.flow - 0.18) < 1e-4)
    assert.equal(dwellFlow.length, 3, 'expected 3 dwell stamps at flow 0.18, got ' + dwellFlow.length)
    const initialFlow = atPos.filter(d => Math.abs(d.flow - 1) < 1e-4)
    assert.equal(initialFlow.length, 1, 'expected 1 initial stamp at flow 1, got ' + initialFlow.length)
  })
}

// Test 4 — airbrush dwell does NOT repeat when no time elapsed.
{
  const pos = { x: 200, y: 200 }
  const pts = [pos, pos, pos]
  const ts = [0, 0, 0]
  const rec = recorded(pts, ts, true)
  injectRecordedStrokeForTesting(rec)
  replayLastStroke()
  const replay = captureDabs()
  const atPos = replay.filter(d => Math.abs(d.x - pos.x) < 0.5 && Math.abs(d.y - pos.y) < 0.5)
  check('airbrush dwell: no repeat when dt=0', () => {
    assert.equal(atPos.length, 1, 'expected single dab at ' + pos.x + ',' + pos.y + ', got ' + atPos.length)
  })
}

// ---------------------------------------------------------------- summary
console.log(failures === 0 ? 'STROKE-REPLAY VALIDATION PASSED' : 'STROKE-REPLAY VALIDATION FAILED (' + failures + ')')
process.exit(failures === 0 ? 0 : 1)
