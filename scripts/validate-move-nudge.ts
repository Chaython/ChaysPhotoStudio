import { strict as assert } from 'node:assert'
import { moveNudgeDelta } from '../src/editor/tools/move-nudge-utils'
import { engine } from '../src/editor/engine/engine'
import { moveTool } from '../src/editor/tools/move'
import type { Layer, PsDocument } from '../src/editor/types'

// Headless canvas shim so engine.deselect() (global ctrl+d path) can clone
// a selection mask without a browser canvas.
class TestCanvas {
  width = 2
  height = 2
  getContext() {
    return {
      drawImage: () => undefined,
      getContextAttributes: () => ({}),
      clearRect: () => undefined,
      save: () => undefined,
      restore: () => undefined,
      putImageData: () => undefined,
      getImageData: () => ({ data: new Uint8ClampedArray(0), width: 0, height: 0 }),
    }
  }
}
Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: { createElement: () => new TestCanvas() },
})

// --- Photoshop-style Move-tool keyboard nudge in document pixels ---
assert.deepEqual(moveNudgeDelta('ArrowLeft', false), { dx: -1, dy: 0 })
assert.deepEqual(moveNudgeDelta('ArrowRight', false), { dx: 1, dy: 0 })
assert.deepEqual(moveNudgeDelta('ArrowUp', false), { dx: 0, dy: -1 })
assert.deepEqual(moveNudgeDelta('ArrowDown', false), { dx: 0, dy: 1 })
assert.deepEqual(moveNudgeDelta('ArrowLeft', true), { dx: -10, dy: 0 })
assert.deepEqual(moveNudgeDelta('ArrowRight', true), { dx: 10, dy: 0 })
assert.deepEqual(moveNudgeDelta('ArrowUp', true), { dx: 0, dy: -10 })
assert.deepEqual(moveNudgeDelta('ArrowDown', true), { dx: 0, dy: 10 })
assert.equal(moveNudgeDelta('Enter', false), null)
assert.equal(moveNudgeDelta('Escape', true), null)

// --- Ctrl/Cmd+D active-layer release vs pixel-selection deselect ---

function synthKey(code: string, key: string, mods: { ctrl?: boolean; meta?: boolean; alt?: boolean } = {}) {
  let prevented = false
  const e = {
    key, code,
    ctrlKey: !!mods.ctrl, metaKey: !!mods.meta, altKey: !!mods.alt,
    repeat: false,
    preventDefault: () => { prevented = true },
  } as unknown as KeyboardEvent
  return { e, prevented: () => prevented }
}

function resetEngineState() {
  engine.docs = []
  ;(engine as any)._activeId = null
}

function moveKeyDown(e: KeyboardEvent): boolean {
  const fn = moveTool.onKeyDown
  if (!fn) throw new Error('move tool exposes no onKeyDown')
  return !!fn(e)
}

function docWithLayer(active: boolean, multiSelect: boolean): PsDocument {
  const l1: Layer = {
    id: 'l1', name: 'Layer 1', kind: 'raster', visible: true,
    opacity: 100, blendMode: 'normal', locked: false, clipped: false,
    canvas: null!, source: null!, mask: null!, hdrPixels: null,
    transform: null, smartFilters: [], maskEnabled: true, vectorMask: null,
    adjustment: null, text: null, shape: null, blendIf: null, fx: null,
    _v: 1, _mv: 1,
  } as unknown as Layer
  const l2: Layer = { ...l1, id: 'l2', name: 'Layer 2' } as unknown as Layer
  const doc: PsDocument = {
    id: 'doc1', name: 'Test', width: 200, height: 200, resolutionPpi: 72,
    activeLayerId: active ? 'l1' : null,
    selectedLayerIds: multiSelect ? ['l1', 'l2'] : undefined,
    layers: multiSelect ? [l1, l2] : [l1],
    savedChannels: [],
    selection: null,
    channelView: 'rgb',
    view: { zoom: 1, panX: 0, panY: 0, rotation: 0 },
    history: { states: [], index: -1 },
    dirty: false, previewFilter: null, previewAdjustment: null,
    _epoch: 1, guides: [],
    _stroke: null, _strokeLayerId: null, _strokeErase: false,
    _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null, _strokeV: 0, _liveDrag: null,
  } as unknown as PsDocument
  engine.docs.push(doc)
  ;(engine as any)._activeId = doc.id
  return doc
}

// 1. Ctrl+D with an active layer: release layer focus, consume the event.
resetEngineState()
const docA = docWithLayer(true, false)
assert.equal(docA.activeLayerId, 'l1', 'precondition: layer focused')
const a = synthKey('KeyD', 'D', { ctrl: true })
assert.equal(moveKeyDown(a.e), true, 'ctrl+d on focused layer is handled')
assert.equal(a.prevented(), true, 'ctrl+d on focused layer is preventDefaulted')
assert.equal(docA.activeLayerId, null, 'active layer focus cleared')
assert.deepEqual(docA.selectedLayerIds, [], 'layer selection cleared')

// 2. Cmd+D with a multi-layer selection: same release behavior.
resetEngineState()
const docB = docWithLayer(true, true)
const b = synthKey('KeyD', 'D', { meta: true })
assert.equal(moveKeyDown(b.e), true, 'cmd+d on focused layers is handled')
assert.equal(b.prevented(), true, 'cmd+d on focused layers is preventDefaulted')
assert.equal(docB.activeLayerId, null, 'active layer focus cleared')
assert.deepEqual(docB.selectedLayerIds, [], 'multi-layer selection cleared')

// 3. Ctrl+D with no layer focus and no pixel selection: not consumed, so the
//    global ctrl+d deselect path (engine.deselect via shortcuts.ts) runs.
resetEngineState()
const docC = docWithLayer(false, false)
assert.equal(docC.activeLayerId, null, 'precondition: no layer focus')
const c = synthKey('KeyD', 'D', { ctrl: true })
assert.equal(moveKeyDown(c.e), false, 'ctrl+d without layer focus is not handled')
assert.equal(c.prevented(), false, 'ctrl+d without layer focus is not preventDefaulted')
assert.equal(docC.activeLayerId, null, 'layer state untouched')
assert.deepEqual(docC.selectedLayerIds, undefined, 'selection state untouched')

// 4. Ctrl+D with no layer focus but a pixel selection: Move stays out of the
//    way; the global deselect clears the pixel selection.
resetEngineState()
const docD = docWithLayer(false, false)
;(docD as any).selection = { mask: new TestCanvas(), bounds: { x: 10, y: 10, w: 100, h: 100 }, _v: 1, _paths: null, _pathsV: -1 }
const d = synthKey('KeyD', 'D', { ctrl: true })
assert.equal(moveKeyDown(d.e), false, 'ctrl+d with pixel selection only is not handled')
assert.equal(d.prevented(), false, 'pixel-selection deselect is not consumed by Move')
engine.deselect()
assert.equal(docD.selection, null, 'global ctrl+d deselect clears the pixel selection')

// 5. Alt+Ctrl+D is never a Move layer-release (global deselect-layer owns it).
resetEngineState()
const docE = docWithLayer(true, false)
const e = synthKey('KeyD', 'D', { ctrl: true, alt: true })
assert.equal(moveKeyDown(e.e), false, 'alt+ctrl+d is not handled by Move')
assert.equal(e.prevented(), false, 'alt+ctrl+d is not preventDefaulted by Move')
assert.equal(docE.activeLayerId, 'l1', 'layer focus untouched by alt+ctrl+d')

console.log('Move ctrl+d layer-release and pixel-selection deselect validation passed')
