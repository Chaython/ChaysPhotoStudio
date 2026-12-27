// Headless Transform Again regression test (Edit > Transform > Again).
//
// Covers the gaps left by the basic implementation:
//   · dedicated Photoshop Ctrl+Shift+T binding + command-registry entry
//   · replay onto a different single layer and a multi-layer selection
//   · group replays recompute their union reference bounds
//   · locked / adjustment / HDR targets are rejected without History noise
//   · a replay records exactly one History step and never re-records itself
//
// Smart layers let the full quad/transformSelectedLayers pipeline run without
// native canvases; the fake canvas surface mirrors validate-history.ts.
import assert from 'node:assert/strict'
import { Engine, engine as appEngine } from '../src/editor/engine/engine'
import { COMMAND_MAP, findCommandByCombo, formatCombo, comboKeyPart, eventCombo, isValidToolBinding, RESERVED_TOOL_KEYS, commandCombo, toolKey, resolvedToolKeyMap, findComboConflicts } from '../src/editor/shortcuts'
import { commands } from '../src/editor/commands/registry'
import '../src/editor/commands/commands'
import type { HistoryState, Layer, PsDocument } from '../src/editor/types'

class TestCanvas {
  width: number
  height: number
  private context: {
    clearRect: () => void
    drawImage: () => void
    getContextAttributes: () => { colorType: 'unorm8'; colorSpace: 'srgb' }
    getImageData: () => { data: Uint8ClampedArray; width: number; height: number }
    putImageData: () => void
    restore: () => void
    save: () => void
  } | null = null

  constructor(width = 2, height = 2) {
    this.width = width
    this.height = height
  }

  getContext() {
    if (!this.context) this.context = {
      clearRect: () => {},
      drawImage: () => {},
      getContextAttributes: () => ({ colorType: 'unorm8', colorSpace: 'srgb' }),
      getImageData: () => ({
        data: new Uint8ClampedArray(this.width * this.height * 4),
        width: this.width,
        height: this.height,
      }),
      putImageData: () => {},
      restore: () => {},
      save: () => {},
    }
    return this.context
  }
}

Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: { createElement: () => new TestCanvas() },
})

function fakeCanvas(width = 2, height = 2): HTMLCanvasElement {
  return new TestCanvas(width, height) as unknown as HTMLCanvasElement
}

function smartLayer(id: string, x: number, y: number, width = 100, height = 50): Layer {
  return {
    id, name: id, kind: 'smart', visible: true, opacity: 100, blendMode: 'normal',
    locked: false, clipped: false, canvas: null, hdrPixels: null,
    source: fakeCanvas(width, height),
    transform: { x, y, scale: 1, rotation: 0 },
    smartFilters: [], mask: null, maskEnabled: true, vectorMask: null,
    adjustment: null, text: null, shape: null, blendIf: null, fx: null,
    _v: 1, _mv: 1,
  }
}

function rasterHdrLayer(id: string, x: number, y: number): Layer {
  return {
    id, name: id, kind: 'raster', visible: true, opacity: 100, blendMode: 'normal',
    locked: false, clipped: false, canvas: fakeCanvas(10, 10),
    hdrPixels: new Float32Array(10 * 10 * 4), offsetX: x, offsetY: y,
    source: null, transform: null, smartFilters: [], mask: null, maskEnabled: true,
    vectorMask: null, adjustment: null, text: null, shape: null,
    blendIf: null, fx: null, _v: 1, _mv: 1,
  }
}

function makeEngine(layers: Layer[], selected: string[], active = selected[0]) {
  const doc = {
    id: 'doc-transform-again', name: 'Transform Again', width: 800, height: 600,
    activeLayerId: active, selectedLayerIds: selected, layers,
    selection: null, savedChannels: [], savedPaths: [], guides: [], colorSamplers: [],
    channelView: 'rgb', channelTarget: 'composite', channelEditingTarget: null,
    view: { zoom: 1, panX: 0, panY: 0 },
    history: { states: [], index: -1 } as { states: HistoryState[]; index: number },
    _epoch: 1, artboards: [], activeArtboardId: null,
  } as unknown as PsDocument
  const engine = new Engine()
  engine.docs = [doc]
  engine.setActiveDocument(doc.id)
  engine.pushHistory('Baseline')
  return { engine, doc }
}

const close = (actual: number, expected: number, label: string) => {
  assert.ok(Math.abs(actual - expected) < 1e-6, `${label}: expected ${expected}, got ${actual}`)
}

/** Length of one quad edge; rotation-safe (unlike an axis-aligned bbox). */
function edge(q: { x: number; y: number }[], index: number): number {
  const a = q[index]
  const b = q[(index + 1) % 4]
  return Math.hypot(b.x - a.x, b.y - a.y)
}

function rotatePoint(p: { x: number; y: number }, center: { x: number; y: number }, degrees: number) {
  const rad = degrees * Math.PI / 180
  const cos = Math.cos(rad), sin = Math.sin(rad)
  const ox = p.x - center.x, oy = p.y - center.y
  return { x: center.x + ox * cos - oy * sin, y: center.y + ox * sin + oy * cos }
}

function quadCenter(q: { x: number; y: number }[]) {
  return {
    x: (Math.min(...q.map(p => p.x)) + Math.max(...q.map(p => p.x))) / 2,
    y: (Math.min(...q.map(p => p.y)) + Math.max(...q.map(p => p.y))) / 2,
  }
}

const lastHistory = (doc: PsDocument) => doc.history.states[doc.history.index]

// ---------------------------------------------------------------- wiring
assert.equal(COMMAND_MAP.transformAgain?.defaultCombo, 'ctrl+shift+t',
  'Transform Again owns the Photoshop Ctrl+Shift+T binding')
assert.equal(findCommandByCombo('ctrl+shift+t'), 'transformAgain',
  'Ctrl+Shift+T dispatches Transform Again, not the previously shadowing Scale Layer/Threshold')
assert.notEqual(COMMAND_MAP.scaleLayer.defaultCombo, 'ctrl+shift+t',
  'Scale Layer moved off Ctrl+Shift+T')
assert.notEqual(COMMAND_MAP.threshold.defaultCombo, 'ctrl+shift+t',
  'Threshold moved off Ctrl+Shift+T')
assert.ok(commands.has('transform-again'), 'Transform Again is in the command registry')
assert.equal(commands.get('transform-again')!.category, 'Edit')

// ------------------------------------------------- record + replay (one layer)
{
  const a = smartLayer('a', 200, 150)
  const b = smartLayer('b', 500, 150)
  const { engine, doc } = makeEngine([a, b], ['a'])

  assert.equal(engine.canRepeatTransform(), false, 'nothing to replay before the first transform')
  assert.equal(engine.repeatLastTransform(), false, 'replay refuses without a recorded transform')

  assert.equal(engine.transformLayer('a', { mode: 'scale', scaleX: 2, scaleY: 2, reference: 'mc' }), true)
  close(edge(engine.layerTransformQuad('a')!, 0), 200, 'first scale doubles width')
  const remembered = (engine as any).lastTransformCommand
  assert.equal(remembered.referenceBounds, undefined, 'single-layer command remembers no group bounds')

  const before = doc.history.states.length
  assert.equal(engine.repeatLastTransform(), true)
  assert.equal(doc.history.states.length, before + 1, 'one replay = exactly one History entry')
  assert.equal(lastHistory(doc).label, 'Transform Scale')
  close(edge(engine.layerTransformQuad('a')!, 0), 400, 'second scale compounds to 4x width')
  assert.equal((engine as any).lastTransformCommand, remembered,
    'a replay never replaces the remembered command')

  // Explicit different target: B takes the same relative transform, A is untouched.
  assert.equal(engine.canRepeatTransform('b'), true)
  assert.equal(engine.repeatLastTransform('b'), true)
  close(edge(engine.layerTransformQuad('a')!, 0), 400, 'explicit target leaves A unchanged')
  close(edge(engine.layerTransformQuad('b')!, 0), 200, 'explicit target scales B by the same factor')

  // Missing target is rejected by the availability probe.
  assert.equal(engine.canRepeatTransform('missing'), false)
  assert.equal(engine.repeatLastTransform('missing'), false)
}

// ------------------------------------------------------ locked / adjustment
{
  const a = smartLayer('a', 200, 150)
  const b = smartLayer('b', 500, 150)
  const { engine, doc } = makeEngine([a, b], ['a'])
  assert.equal(engine.transformLayer('a', { mode: 'rotate', rotation: 15 }), true)

  b.locked = true
  const states = doc.history.states.length
  assert.equal(engine.canRepeatTransform('b'), false, 'locked target is unavailable')
  assert.equal(engine.repeatLastTransform('b'), false, 'locked target never mutates')
  assert.equal(doc.history.states.length, states, 'rejected replay adds no History entry')

  const adjustment: Layer = {
    ...smartLayer('adj', 300, 300),
    kind: 'adjustment', source: null, transform: null,
    adjustment: { type: 'invert', params: {} },
  }
  doc.layers.push(adjustment)
  assert.equal(engine.canRepeatTransform('adj'), false, 'adjustment layers have no transformable pixels')
}

// --------------------------------------- group replay + fresh union reference
{
  const a = smartLayer('a', 150, 150)
  const b = smartLayer('b', 450, 150)
  const { engine, doc } = makeEngine([a, b], ['a', 'b'])

  assert.equal(engine.transformSelectedLayers(['a', 'b'], { mode: 'rotate', rotation: 90, reference: 'mc' }), true)
  const remembered = (engine as any).lastTransformCommand
  assert.equal(remembered.referenceBounds, undefined,
    'group command is remembered relative so a new target set can recompute its pivot')

  // Move B after the first transform. A stale original union pivot would now
  // rotate A around the wrong point; only a fresh union pivot is correct.
  const bt = b.transform!
  b.transform = {
    ...bt,
    x: bt.x + 100,
    quad: bt.quad?.map(p => ({ ...p, x: p.x + 100 })) as typeof bt.quad,
  }
  const beforeA = engine.layerTransformQuad('a')!
  const beforeB = engine.layerTransformQuad('b')!
  const unionCorners = [...beforeA, ...beforeB]
  const unionCenter = {
    x: (Math.min(...unionCorners.map(p => p.x)) + Math.max(...unionCorners.map(p => p.x))) / 2,
    y: (Math.min(...unionCorners.map(p => p.y)) + Math.max(...unionCorners.map(p => p.y))) / 2,
  }

  assert.equal(engine.canRepeatTransform(), true, 'multi-selection is a repeatable target')
  assert.equal(engine.repeatLastTransform(), true)
  const afterA = engine.layerTransformQuad('a')!
  const afterB = engine.layerTransformQuad('b')!
  for (let i = 0; i < 4; i++) {
    const expectedA = rotatePoint(beforeA[i], unionCenter, 90)
    const expectedB = rotatePoint(beforeB[i], unionCenter, 90)
    close(afterA[i].x, expectedA.x, `group replay A corner ${i} X uses fresh union pivot`)
    close(afterA[i].y, expectedA.y, `group replay A corner ${i} Y uses fresh union pivot`)
    close(afterB[i].x, expectedB.x, `group replay B corner ${i} X uses fresh union pivot`)
    close(afterB[i].y, expectedB.y, `group replay B corner ${i} Y uses fresh union pivot`)
  }

  // A remembered group command can still be applied to one explicit layer,
  // rotating around that layer's own center rather than the old group center.
  const singleBase = engine.layerTransformQuad('a')!
  const singleCenter = quadCenter(singleBase)
  const bBefore = engine.layerTransformQuad('b')!
  assert.equal(engine.repeatLastTransform('a'), true)
  const singleAfter = engine.layerTransformQuad('a')!
  for (let i = 0; i < 4; i++) {
    const expected = rotatePoint(singleBase[i], singleCenter, 90)
    close(singleAfter[i].x, expected.x, `single target from group command corner ${i} X`)
    close(singleAfter[i].y, expected.y, `single target from group command corner ${i} Y`)
  }
  const bAfter = engine.layerTransformQuad('b')!
  for (let i = 0; i < 4; i++) {
    close(bAfter[i].x, bBefore[i].x, 'single target leaves the other layer X untouched')
    close(bAfter[i].y, bBefore[i].y, 'single target leaves the other layer Y untouched')
  }
}

// ---------------------------------------------------------- HDR safeguards
{
  const a = smartLayer('a', 200, 150)
  const hdr = rasterHdrLayer('hdr', 400, 150)
  const { engine, doc } = makeEngine([a, hdr], ['a'])
  const identityWarp = {
    u: [0, 1], v: [0, 1],
    points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }],
  }
  assert.equal(engine.transformLayer('a', { mode: 'warp', warp: identityWarp }), true)

  const states = doc.history.states.length
  assert.equal(engine.canRepeatTransform('hdr'), false,
    'warp cannot replay onto a 32-bit HDR raster layer')
  assert.equal(engine.repeatLastTransform('hdr'), false)
  assert.equal(doc.history.states.length, states, 'HDR rejection records no History entry')

  // A single-layer 90° rotation would be exact, but a mixed selection is not:
  // group transforms remain unavailable for HDR raster content.
  assert.equal(engine.transformLayer('a', { mode: 'rotate', rotation: 90 }), true)
  assert.equal(engine.canRepeatTransform(), true, 'single smart target is repeatable')
  doc.selectedLayerIds = ['a', 'hdr']
  assert.equal(engine.canRepeatTransform(), false, 'HDR layer in a group target is rejected')
}

// The singleton registry engine stays untouched by this fixture; keep the
// import meaningful without mutating app state.
assert.equal(appEngine.activeDoc, null)

// Combo formatting, key-part extraction, event decoding and tool-binding rules.
assert.strictEqual(formatCombo('ctrl+s'), 'Ctrl+S', 'formatCombo capitalises modifiers')
assert.strictEqual(formatCombo(''), '—', 'formatCombo of an empty combo is an em dash')
assert.strictEqual(formatCombo('shift+a'), 'Shift+A', 'formatCombo capitalises shift+letter')
assert.strictEqual(comboKeyPart('ctrl+alt+s'), 's', 'comboKeyPart returns the final key')
assert.strictEqual(eventCombo({ code: 'KeyS', key: 's', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false } as never), 'ctrl+s', 'eventCombo decodes a ctrl+key event')
assert.strictEqual(isValidToolBinding('b'), true, 'a plain letter is a valid tool binding')
assert.strictEqual(isValidToolBinding('x'), false, 'a reserved key is not a valid tool binding')
assert.strictEqual(isValidToolBinding('ctrl+b'), false, 'ctrl is command-only')
assert.strictEqual(isValidToolBinding('shift+b'), true, 'shift+letter is allowed')
assert.ok(RESERVED_TOOL_KEYS.has('x') && RESERVED_TOOL_KEYS.has('d'), 'reserved keys include x and d')
assert.strictEqual(isValidToolBinding('5'), false, 'a digit is not a valid tool binding')
assert.strictEqual(isValidToolBinding('abc'), false, 'a multi-character key is not a valid tool binding')
assert.strictEqual(isValidToolBinding('alt+b'), false, 'alt is command-only')
assert.strictEqual(isValidToolBinding(''), false, 'an empty combo is not a valid tool binding')
assert.strictEqual(formatCombo('delete'), 'Delete', 'formatCombo maps the delete label')
assert.strictEqual(formatCombo('s'), 'S', 'formatCombo uppercases a lone letter')
assert.strictEqual(formatCombo('escape'), 'Esc', 'formatCombo maps the escape label')
assert.strictEqual(comboKeyPart(''), '', 'comboKeyPart of an empty combo is empty')

// Store-backed resolution: command combos, tool keys, the resolved keymap and conflicts.
{
  const first = Object.keys(COMMAND_MAP)[0]
  assert.strictEqual(commandCombo(first as never), COMMAND_MAP[first].defaultCombo, 'commandCombo falls back to the default combo')
  assert.strictEqual(toolKey('brush' as never), 'b', 'brush tool key')
  assert.strictEqual(toolKey('move' as never), 'v', 'move tool key')
  const map = resolvedToolKeyMap()
  assert.ok(Object.keys(map).length > 0, 'resolved keymap is not empty')
  assert.deepStrictEqual(map[toolKey('brush' as never)], ['brush', 'pencil', 'mixer-brush', 'color-replacement'], 'the brush key cycles its tools')
  const conflicts = findComboConflicts(toolKey('brush' as never), {})
  assert.deepStrictEqual(conflicts.tools, ['brush', 'pencil', 'mixer-brush', 'color-replacement'], 'conflicts list the tools on the key')
}

console.log('Transform Again: shortcut/registry wiring, combo formatting/binding rules, command/tool key resolution, explicit targets, fresh group pivots, guard rails and History isolation passed')
