// Direct Selection must not reuse an anchor index from a previously selected
// path. Each vector-mask component is a separate editable path, so selecting a
// different component has to clear (or re-hit-test) the active anchor before a
// pointer-down can start a handle drag.
import assert from 'node:assert/strict'
import { engine } from '../src/editor/engine/engine'
import { directSelectTool } from '../src/editor/tools/direct-select'
import type { PathAnchor, PointerInfo, PsDocument } from '../src/editor/types'

const anchor = (x: number, y: number, outX = 0, outY = 0): PathAnchor => ({
  x, y, inX: -outX, inY: -outY, outX, outY, pair: true,
})

const rect = (x: number, y: number, w: number, h: number): PathAnchor[] => [
  anchor(x, y), anchor(x + w, y), anchor(x + w, y + h), anchor(x, y + h),
]

const pointer = (x: number, y: number): PointerInfo => ({
  docX: x, docY: y, rawX: x, rawY: y,
  shift: false, alt: false, ctrl: false, meta: false,
  pressure: 1, tiltX: 0, tiltY: 0, twist: 0,
  button: 0, pointerType: 'mouse', isStart: false, isEnd: false,
})

const doc = {
  id: 'direct-select-doc', name: 'Direct Select', width: 200, height: 100,
  layers: [{
    id: 'mask-layer', name: 'Masked', kind: 'shape', visible: true, opacity: 100,
    blendMode: 'normal', locked: false, clipped: false, canvas: null,
    source: null, mask: null, hdrPixels: null, hdrColorSpace: 'srgb',
    transform: null, smartFilters: [], maskEnabled: true,
    vectorMask: {
      enabled: true, closed: true,
      anchors: rect(0, 0, 20, 20),
      paths: [
        { op: 'add', closed: true, anchors: rect(0, 0, 20, 20) },
        // The first anchor's outgoing handle extends into the component away
        // from every anchor, so the old anchor index can only be reached via a
        // stale handle hit-test.
        { op: 'add', closed: true, anchors: [anchor(100, 0, 30, 5), anchor(140, 0), anchor(140, 20), anchor(100, 20)] },
      ],
    },
    adjustment: null, text: null, shape: null, blendIf: null, fx: null,
    _v: 1, _mv: 1, offsetX: 0, offsetY: 0,
  }],
  activeLayerId: 'mask-layer', selection: null, channelView: 'rgb',
  channelTarget: 'composite', channelEditingTarget: null,
  savedChannels: [], savedPaths: [], view: { zoom: 1, panX: 0, panY: 0 },
  _epoch: 1, _stroke: null, _strokeLayerId: null, _strokeErase: false,
  _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null,
  _strokeBgColor: null, _strokeV: 0, _liveDrag: null,
  history: { states: [], index: -1 },
} as unknown as PsDocument

engine.docs.push(doc)
engine.setActiveDocument(doc.id)
const layer = doc.layers[0]
const paths = layer.vectorMask!.paths!

// Select an anchor on the first compound component.
directSelectTool.onPointerDown!(pointer(0, 0))
directSelectTool.onPointerUp!(pointer(0, 0))

// Click the second component's outline away from its anchors. The first
// component's active anchor must not be reused against this path.
directSelectTool.onPointerDown!(pointer(130, 5))
directSelectTool.onPointerMove!(pointer(135, 6))
directSelectTool.onPointerUp!(pointer(135, 6))
assert.deepEqual(paths[1].anchors[0], anchor(100, 0, 30, 5),
  'switching components must not start a handle drag from the previous anchor')

// Once an anchor on the second component is explicitly selected, its handles
// remain editable.
directSelectTool.onPointerDown!(pointer(100, 0))
directSelectTool.onPointerUp!(pointer(100, 0))
directSelectTool.onPointerDown!(pointer(130, 5))
directSelectTool.onPointerMove!(pointer(135, 6))
directSelectTool.onPointerUp!(pointer(135, 6))
assert.equal(paths[1].anchors[0].outX, 35, 'the selected anchor handle follows the pointer')
assert.equal(paths[1].anchors[0].outY, 6, 'the selected anchor handle follows the pointer')
assert.equal(paths[1].anchors[0].inX, -35, 'a paired handle mirrors the outgoing handle')
assert.deepEqual(paths[0].anchors[0], anchor(0, 0),
  'editing one component leaves the other component untouched')

// A non-primary button never starts a handle drag.
const rightClick = pointer(100, 0)
rightClick.button = 2
directSelectTool.onPointerDown!(rightClick)
const rightMove = pointer(120, 20)
rightMove.button = 2
directSelectTool.onPointerMove!(rightMove)
directSelectTool.onPointerUp!(rightMove)
assert.equal(paths[1].anchors[0].outX, 35, 'a right-button drag leaves the handle alone')
assert.equal(paths[1].anchors[0].outY, 6, 'a right-button drag leaves the handle Y alone')

directSelectTool.onDeactivate?.()
console.log('Direct Selection component switching validated')
