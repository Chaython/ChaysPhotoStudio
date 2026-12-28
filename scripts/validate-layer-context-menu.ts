import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  LAYER_CONTEXT_MENU_SECTIONS,
  LAYER_CONTEXT_MENU_STORAGE_KEY,
  defaultLayerContextPreferences,
  normalizeLayerContextPreferences,
  moveLayerContextAction,
  setLayerContextActionVisible,
  loadLayerContextPreferences,
  saveLayerContextPreferences,
} from '../src/editor/components/workspace/layer-context-menu-config'

const defaults = defaultLayerContextPreferences()
const all = LAYER_CONTEXT_MENU_SECTIONS.flatMap(group => group.entries.map(entry => entry.id))
assert.equal(new Set(all).size, all.length, 'Action IDs must be globally unique')
assert.equal(Object.keys(defaults.order).length, LAYER_CONTEXT_MENU_SECTIONS.length)
assert.equal(defaults.hidden.length, 0)
assert.deepEqual(normalizeLayerContextPreferences(null), defaults)
assert.equal(defaults.order.masks.length, 7, 'Layer mask and clipping actions must remain customizable')
assert.ok(defaults.order.convert.includes('trim'), 'Trim to Content must remain available')
const priorVersion = normalizeLayerContextPreferences({ hidden: ['transform'], order: { edit: ['paste', 'undo'] } })
assert.equal(priorVersion.order.masks.length, defaults.order.masks.length, 'Old saved preferences acquire new sections')
assert.ok(priorVersion.order.convert.includes('trim'), 'Old saved preferences acquire new commands')
assert.deepEqual(priorVersion.order.edit.slice(0, 2), ['paste', 'undo'])
assert.ok(priorVersion.hidden.includes('transform'))

const hidden = setLayerContextActionVisible(defaults, 'transform', false)
assert.ok(hidden.hidden.includes('transform'))
assert.ok(!defaults.hidden.includes('transform'), 'Updates must not mutate their inputs')
const shown = setLayerContextActionVisible(hidden, 'transform', true)
assert.ok(!shown.hidden.includes('transform'))

const moved = moveLayerContextAction(defaults, 'operations', 'transform', -1)
assert.equal(moved.order.operations[2], 'transform')
assert.equal(moved.order.operations[3], 'center')
assert.equal(defaults.order.operations[0], 'expand')
assert.equal(defaults.order.operations[1], 'write-below')
assert.equal(defaults.order.operations[2], 'center')
assert.equal(defaults.order.operations[3], 'transform')
assert.deepEqual(moveLayerContextAction(defaults, 'operations', 'expand', -1), defaults, 'Top boundary nudge must be stable')
assert.deepEqual(moveLayerContextAction(defaults, 'edit', 'expand', 1), defaults, 'Wrong-group nudge must be stable')

const corrupt = normalizeLayerContextPreferences({
  hidden: ['transform', 'transform', '__proto__', 1, null, 'does-not-exist'],
  order: {
    edit: ['paste', 'paste', '__proto__', 'undo', 123],
    operations: ['delete', 'matting', 'unknown'],
  },
})
assert.deepEqual(corrupt.hidden, ['transform'])
assert.equal(corrupt.order.edit[0], 'paste')
assert.equal(corrupt.order.edit[1], 'undo')
assert.equal(corrupt.order.operations[0], 'matting')
assert.equal(corrupt.order.operations.length, defaults.order.operations.length)
assert.equal(corrupt.order.edit.length, defaults.order.edit.length)

const file = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const context = file('src/editor/components/workspace/canvas-context-menu.tsx')
const workspace = file('src/editor/components/workspace/canvas-workspace.tsx')
const panel = file('src/editor/components/panels/layers-panel.tsx')
const hook = file('src/editor/components/workspace/use-layer-context-menu-preferences.ts')
const editor = file('src/editor/components/workspace/layer-context-menu-editor.tsx')
for (const id of all) {
  assert.ok(context.includes(`'${id}':`), `Menu action missing: ${id}`)
}
assert.match(context, /safePreferences\.order\[section\.id\]/)
assert.match(context, /onSelect=\{onCustomize\}/)
assert.match(workspace, /useLayerContextMenuPreferences\(\)/)
assert.match(panel, /useLayerContextMenuPreferences\(\)/)
assert.match(panel, /onContextMenu=\{[^}]*onContextActivate\(\)/)
assert.match(panel, /<CanvasLayerMenuContent layerId=\{meta\.id\}/)
assert.match(hook, /useSyncExternalStore\(subscribe, getSnapshot/)
assert.match(hook, /saveLayerContextPreferences\(snapshot\)/)
assert.match(hook, /snapshot = normalizeLayerContextPreferences\(prefs\)/)
assert.match(hook, /addEventListener\('storage', onStorage\)/)
assert.match(editor, /onChange\(defaultLayerContextPreferences\(\)\)/)

// Catalog structure: seven sections, non-empty labels, versioned storage key.
assert.equal(LAYER_CONTEXT_MENU_SECTIONS.length, 7, 'seven context-menu sections')
assert.equal(new Set(LAYER_CONTEXT_MENU_SECTIONS.map(s => s.id)).size, 7, 'section ids are unique')

// Task 10: operations order is expand, write-below, center, transform.
const operations = LAYER_CONTEXT_MENU_SECTIONS.find(s => s.id === 'operations')!
assert.deepEqual(operations.entries.map(e => e.id).slice(0, 4), ['expand', 'write-below', 'center', 'transform'], 'operations order: expand, write-below, center, transform')
assert.equal(defaults.order.operations.slice(0, 4).join(','), 'expand,write-below,center,transform', 'default order: expand, write-below, center, transform')

// Real engine callbacks wired for the two new actions.
assert.match(context, /'write-below':/, 'write-below action key present')
assert.match(context, /'center':/, 'center action key present')
assert.match(context, /engine\.addTextLayer\(/, 'write-below calls engine.addTextLayer')
assert.match(context, /engine\.reorderLayer\(created\.id, idx/, 'write-below inserts below clicked layer (structural stack)')
assert.match(context, /engine\.focusLayerFromContextMenu\(/, 'center focuses the clicked layer')
assert.match(context, /engine\.alignSelected\('hcenter', 'canvas'/, 'center aligns horizontally to canvas')
assert.match(context, /engine\.alignSelected\('vcenter', 'canvas'/, 'center aligns vertically to canvas')
assert.match(context, /AlignCenter \/>/, 'center action renders alignment icon')
assert.match(context, /ArrowDown \/>/, 'write-below action renders stack-order icon')

// Stack-order + alignment runtime checks against a real Engine document.
// Minimal Canvas2D stub so createCanvas (used by newDocument/newLayer) runs headless.
class FakeImageData {
  data: Uint8ClampedArray; width: number; height: number
  constructor(data: Uint8ClampedArray, w: number, h: number) { this.data = data; this.width = w; this.height = h }
}
class FakeCtx {
  canvas: FakeCanvas; globalAlpha = 1; globalCompositeOperation = 'source-over'
  private stack: Array<{ ga: number; gco: string }> = []
  constructor(canvas: FakeCanvas) { this.canvas = canvas }
  save() { this.stack.push({ ga: this.globalAlpha, gco: this.globalCompositeOperation }) }
  restore() { const s = this.stack.pop(); if (s) { this.globalAlpha = s.ga; this.globalCompositeOperation = s.gco } }
  clearRect() { } fillRect() { } drawImage() { } putImageData() { }
  getImageData() { return new FakeImageData(new Uint8ClampedArray(0), 0, 0) }
  getContextAttributes() { return { colorType: 'unorm8', colorSpace: 'srgb' } }
  translate() { } scale() { } rotate() { } transform() { }
}
class FakeCanvas {
  _w = 1; _h = 1; _data = new Uint8ClampedArray(4); _ctx = new FakeCtx(this)
  _setSize(w: number, h: number) { this._w = Math.max(1, Math.floor(w)); this._h = Math.max(1, Math.floor(h)); this._data = new Uint8ClampedArray(this._w * this._h * 4) }
  get width() { return this._w } set width(v: number) { this._setSize(v, this._h) }
  get height() { return this._h } set height(v: number) { this._setSize(this._w, v) }
  getContext() { return this._ctx }
  toDataURL() { return 'data:image/png;base64,stub' }
}
Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: { createElement: () => new FakeCanvas() } })
Object.defineProperty(globalThis, 'ImageData', { configurable: true, writable: true, value: FakeImageData })

import { Engine } from '../src/editor/engine/engine'
const eng = new Engine()
const doc = eng.newDocument({ name: 'Test', width: 800, height: 600 })
const clicked = doc.layers.find(l => l.id === doc.activeLayerId)!
clicked.offsetX = 100
clicked.offsetY = 100

// write-below: addTextLayer + reorderLayer puts the new empty text layer immediately below clicked.
const beforeIdx = doc.layers.findIndex(l => l.id === clicked.id)
const created = eng.addTextLayer({ content: '', x: 0, y: 0 })
eng.reorderLayer(created!.id, beforeIdx, { scope: 'global' })
const afterCreated = doc.layers.findIndex(l => l.id === created!.id)
const afterClicked = doc.layers.findIndex(l => l.id === clicked.id)
assert.ok(created, 'write-below creates a text layer')
assert.equal(doc.layers[afterCreated].kind, 'text', 'inserted layer is an empty text layer')
assert.equal(afterCreated, afterClicked - 1, 'write-below inserts text layer immediately below clicked layer in doc.layers')
assert.equal(doc.layers[afterClicked].id, clicked.id, 'clicked layer shifted down one stack slot')

// center: focusLayerFromContextMenu + alignSelected('hcenter'|'vcenter', 'canvas', scope) centers content on the document.
eng.focusLayerFromContextMenu(clicked.id)
eng.alignSelected('hcenter', 'canvas', 'global')
eng.alignSelected('vcenter', 'canvas', 'global')
const r = eng.layerContentRect(clicked.id)!
const contentCenterX = r.x + r.w / 2
const contentCenterY = r.y + r.h / 2
assert.equal(eng.activeDoc!.activeLayerId, clicked.id, 'center focuses the clicked layer')
assert.equal(contentCenterX, doc.width / 2, 'center aligns content-rect center X to document center')
assert.equal(contentCenterY, doc.height / 2, 'center aligns content-rect center Y to document center')

for (const section of LAYER_CONTEXT_MENU_SECTIONS) {
  assert.ok(section.label.trim().length > 0, 'every section has a label: ' + section.id)
  assert.ok(section.entries.length > 0, 'every section has entries: ' + section.id)
}
assert.equal(LAYER_CONTEXT_MENU_STORAGE_KEY, 'zphoto-layer-context-menu-v1', 'versioned storage key')

// Headless load/save: no window, so load returns defaults and save is a no-op.
assert.deepEqual(loadLayerContextPreferences(), defaults, 'headless load returns defaults')
assert.doesNotThrow(() => saveLayerContextPreferences(defaults), 'headless save is a guarded no-op')

console.log(`Validated ${all.length} editable actions in shared canvas/Layers menus, migration and reset.`)
