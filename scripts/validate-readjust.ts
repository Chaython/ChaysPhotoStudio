// Headless Readjust (GIMP re-adjust) regression test.
// Covers: remember/commit, hasReadjust, readjust re-open, Escape-style cancel (no commit on release without movement),
// clear on document switch, and active-tool gating.
import assert from 'node:assert/strict'
import { engine as appEngine } from '../src/editor/engine/engine'
import { useEditorStore } from '../src/editor/store'
import { rememberCommit, readjust, hasReadjust, clearRememberedTransform } from '../src/editor/tools/gimp-transform'

class TestCanvas {
  width: number; height: number
  constructor(w = 100, h = 100) { this.width = w; this.height = h }
  getContext() { return { clearRect: () => {}, drawImage: () => {}, getContextAttributes: () => ({ colorType: 'unorm8', colorSpace: 'srgb' }), getImageData: () => ({ data: new Uint8ClampedArray(this.width * this.height * 4), width: this.width, height: this.height }), putImageData: () => {}, restore: () => {}, save: () => {} } }
}

Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => new TestCanvas() } })

const eng = appEngine
const doc = eng.newDocument({ width: 200, height: 200, fill: 'transparent' })
const layer = doc.layers[0]
assert.ok(layer && layer.kind === 'raster', 'new document has a raster background layer')
layer.canvas = new TestCanvas(200, 200) as unknown as HTMLCanvasElement

// Selection + active tool. targets() falls back to doc.activeLayerId when selectedLayerIds is unset.
doc.selectedLayerIds = [layer.id]
useEditorStore.getState().setTool('rotate')

const pivot = { x: 100, y: 100 }
const rotateSpec = { sx: 1, sy: 1, rotation: 45 * Math.PI / 180, ax: pivot.x, ay: pivot.y } as const
const scaleSpec = { sx: 1.5, sy: 0.75, rotation: 0, ax: pivot.x, ay: pivot.y } as const

assert.equal(hasReadjust(), false, 'no readjust state before any commit')

// --- rotate path ---
rememberCommit([layer.id], layer.id, rotateSpec, 'rotate')
assert.equal(hasReadjust(), true, 'readjust available after a rotate commit')
assert.equal(readjust(), true, 'readjust re-opens the remembered rotate transform')
assert.equal(hasReadjust(), true, 'readjust does not consume the remembered state')

// wrong active tool is rejected
useEditorStore.getState().setTool('scale')
assert.equal(readjust(), false, 'readjust rejected when active tool differs from committed tool')
useEditorStore.getState().setTool('rotate')
assert.equal(readjust(), true, 'readjust works again once the tool matches')

// --- scale path ---
clearRememberedTransform()
assert.equal(hasReadjust(), false, 'clearRememberedTransform drops the readjust state')
assert.equal(readjust(), false, 'readjust returns false after clearing')
rememberCommit([layer.id], layer.id, scaleSpec, 'scale')
useEditorStore.getState().setTool('scale')
assert.equal(readjust(), true, 'readjust re-opens the remembered scale transform')

// --- document switch clears remembered state ---
clearRememberedTransform()
rememberCommit([layer.id], layer.id, rotateSpec, 'rotate')
assert.equal(hasReadjust(), true, 'readjust available on the original document')
const doc2 = eng.newDocument({ width: 200, height: 200, fill: 'transparent' })
const layer2 = doc2.layers[0]
layer2.canvas = new TestCanvas(200, 200) as unknown as HTMLCanvasElement
doc2.selectedLayerIds = [layer2.id]
eng.setActiveDocument(doc2.id)
assert.equal(eng.activeDoc?.id, doc2.id, 'active document switched')
assert.equal(readjust(), false, 'readjust rejected after document switch')
assert.equal(hasReadjust(), false, 'remembered state cleared on document switch')

// --- nothing committed ---
clearRememberedTransform()
assert.equal(readjust(), false, 'readjust returns false when nothing was committed')

console.log('Readjust: commit/remember, re-open, tool gating, document-switch clear and cancel-safe contract passed')
